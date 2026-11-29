module RedmineSubnavigation
  class Hooks < Redmine::Hook::ViewListener
    include RedmineSubnavigation::WikiSidebarHelper

    MEMO_ENV_KEY = 'redmine_subnavigation.sidebar_content'.freeze

    def view_layouts_base_html_head(context = {})
      stylesheet_link_tag('wiki_sidebar', plugin: 'redmine_subnavigation') +
        javascript_include_tag('wiki_sidebar', plugin: 'redmine_subnavigation')
    end

    def view_layouts_base_body_top(context = {})
      settings = Setting.plugin_redmine_subnavigation || {}
      output = []

      if setting_enabled?(settings['sticky_top_menu'])
        output << '<script>document.body.classList.add("mini-sidebar-sticky-top-menu");</script>'
      end

      # Only reserve grid space on <body> when sidebar HTML will actually be rendered!
      sidebar_content = sidebar_content_for_context(context, settings)
      if sidebar_content.present?
        safe_mode = settings['sidebar_mode'].to_s.gsub(/[^a-z0-9_-]/i, '')
        hide_breadcrumb = setting_enabled?(settings['hide_breadcrumb']) && safe_mode == 'project_wiki'

        output << <<~HTML.html_safe
          <script>
            (function() {
              var isClosed = localStorage.getItem('redmine_mini_wiki_sidebar_closed') === 'true';
              var storedWidth = localStorage.getItem('redmine_mini_wiki_sidebar_width');
              var isEdit = document.body.classList.contains('action-edit') || document.body.classList.contains('action-update');

              if (isClosed || isEdit) {
                document.body.classList.add('mini-wiki-sidebar-closed');
                document.body.style.setProperty('--subnav-current-width', '20px');
              } else {
                var w = storedWidth ? storedWidth + 'px' : '280px';
                document.body.style.setProperty('--subnav-current-width', w);
              }
              document.body.classList.add('has-mini-wiki-sidebar');
              document.body.classList.add('mini-sidebar-mode-#{safe_mode}');

              if (#{hide_breadcrumb}) {
                document.body.classList.add('mini-sidebar-hide-breadcrumb');
              }

              document.body.classList.add('no-transition');
            })();
          </script>
        HTML
      end

      output.join("\n").html_safe
    end

    # Render inside #wrapper (via view_layouts_base_content) so PJAX / wrapper-swapping
    # navigations (e.g. clicking the Wiki tab) receive #mini-wiki-sidebar in the new #wrapper,
    # and synchronously hoist it before #header prior to first paint.
    def view_layouts_base_content(context = {})
      settings = Setting.plugin_redmine_subnavigation || {}
      sidebar_content = sidebar_content_for_context(context, settings)
      return '' if sidebar_content.blank?

      <<~HTML.html_safe
        <div id="mini-wiki-sidebar" class="mini-wiki-sidebar">
          <div class="mini-wiki-sidebar-toggle" onclick="toggleWikiSidebar()">
            <span class="icon"></span>
          </div>
          <div class="mini-wiki-sidebar-content">
            #{sidebar_content}
          </div>
        </div>
        <script>
          (function() {
            var s = document.getElementById('mini-wiki-sidebar');
            var w = document.getElementById('wrapper');
            var h = document.getElementById('header');
            if (s && w && s.parentElement !== w) {
              if (h && h.parentElement === w) {
                w.insertBefore(s, h);
              } else {
                w.prepend(s);
              }
            }
          })();
        </script>
      HTML
    end

    def view_layouts_base_body_bottom(context = {})
      ''
    end

    private

    def setting_enabled?(value)
      value.to_s == '1' || value == true
    end

    def sidebar_content_for_context(context, settings)
      req = context[:request]
      if req && req.env.key?(MEMO_ENV_KEY)
        return req.env[MEMO_ENV_KEY]
      end

      content = build_sidebar_content(context, settings)
      req.env[MEMO_ENV_KEY] = content if req
      content
    end

    def build_sidebar_content(context, settings)
      return '' unless should_render_sidebar?(context, settings)

      mode = settings['sidebar_mode']
      project = context[:project]

      if project
        if mode == 'project_wiki'
          root_project = project.root
          tree_project_ids = root_project.self_and_descendants.visible.pluck(:id)

          project_query = Project.where(id: tree_project_ids)
          project_sig = "#{project_query.count}-#{project_query.maximum(:updated_on).to_f}"

          begin
            wiki_pages_query = WikiPage.joins(wiki: :project).where(projects: { id: tree_project_ids })
            p_count = wiki_pages_query.count
            max_c_up = WikiContent.joins(page: { wiki: :project })
                                  .where(projects: { id: tree_project_ids })
                                  .maximum('wiki_contents.updated_on').to_f
            wiki_sig = "#{p_count}-#{max_c_up}"
          rescue => _e
            wiki_sig = '0-0-0'
          end

          tree_version = "#{project_sig}|#{wiki_sig}"
          cache_identifier = "root/#{root_project.id}"
        else
          project_sig = project.updated_on.to_f.to_s

          begin
            if project.wiki
              pages = project.wiki.pages
              p_count = pages.count
              max_c_up = WikiContent.where(page_id: pages.select(:id)).maximum('wiki_contents.updated_on').to_f
              wiki_sig = "#{p_count}-#{max_c_up}"
            else
              wiki_sig = '0-0-0'
            end
          rescue => _e
            wiki_sig = '0-0-0'
          end

          tree_version = "#{project_sig}|#{wiki_sig}"
          cache_identifier = "project/#{project.id}"
        end
      else
        visible_projects = Project.visible
        tree_version = "#{visible_projects.count}-#{visible_projects.maximum(:updated_on).to_f}"
        cache_identifier = 'global'
      end

      cache_key = [
        'redmine_subnavigation',
        'sidebar',
        cache_identifier,
        tree_version,
        User.current.id,
        mode,
        settings['header_max_depth']
      ].join('/')

      Rails.cache.fetch(cache_key, expires_in: 10.minutes) do
        render_sidebar_navigation(project, mode)
      end.to_s
    end

    def should_render_sidebar?(context, settings)
      mode = settings['sidebar_mode']
      return false if mode.blank? || mode == 'none'

      project = context[:project]

      if project
        return false if project.new_record?
        return false unless project.module_enabled?(:subnavigation)

        if mode == 'wiki'
          is_wiki = context[:controller].is_a?(WikiController)
          return false unless is_wiki

          page = context[:controller].instance_variable_get(:@page)
          return false if page.nil? || page.new_record? || page.content.nil?

          return project.module_enabled?(:wiki) &&
                 User.current.allowed_to?(:view_wiki_pages, project) &&
                 User.current.allowed_to?(:view_subnavigation, project)
        else
          return User.current.allowed_to?(:view_subnavigation, project)
        end
      else
        # Global Context (e.g. /, /projects, /activity, /issues):
        # Never render a sidebar in 'wiki' ("Wiki & Headings") mode because there is no project wiki!
        return false unless mode == 'project_wiki' && setting_enabled?(settings['show_on_globally'])

        path = context[:request]&.path.to_s
        controller_name = context[:controller]&.controller_name.to_s

        if context[:controller].is_a?(ProjectsController) && path == '/projects'
          return true
        end

        excluded_paths = [
          '/admin', '/login', '/account', '/my', '/settings', '/users',
          '/groups', '/roles', '/trackers', '/auth_sources', '/enumerations',
          '/issue_statuses', '/workflows', '/custom_fields'
        ]

        excluded_controllers = [
          'admin', 'account', 'my', 'settings', 'users', 'groups', 'roles',
          'trackers', 'auth_sources', 'enumerations', 'issue_statuses',
          'workflows', 'custom_fields'
        ]

        is_excluded = excluded_paths.any? { |p| path.start_with?(p) } ||
                      excluded_controllers.include?(controller_name)

        return true unless is_excluded
        return true if path == '/activity'
      end

      false
    end
  end
end

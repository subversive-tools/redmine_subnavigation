require File.expand_path('../../test_helper', __FILE__)

class StickyTopMenuTest < Redmine::IntegrationTest
  fixtures :projects, :users, :roles, :members, :member_roles, :enabled_modules

  def setup
    @original_settings = Setting.plugin_redmine_subnavigation.dup
    @project = Project.find(1)
  end

  def teardown
    Setting.plugin_redmine_subnavigation = @original_settings
  end

  def test_sticky_top_menu_applied_globally_on_non_wiki_pages
    Setting.plugin_redmine_subnavigation = {
      'sidebar_mode' => 'wiki',
      'header_max_depth' => '3',
      'hide_breadcrumb' => false,
      'sticky_top_menu' => '1',
      'show_on_globally' => false
    }

    # Global projects list (no sidebar rendered in 'wiki' mode)
    get '/projects'
    assert_response :success
    assert_includes response.body, 'mini-sidebar-sticky-top-menu'
    assert_not_includes response.body, 'has-mini-wiki-sidebar'

    # Project overview page (no sidebar rendered in 'wiki' mode)
    get "/projects/#{@project.identifier}"
    assert_response :success
    assert_includes response.body, 'mini-sidebar-sticky-top-menu'
    assert_not_includes response.body, 'has-mini-wiki-sidebar'
  end

  def test_wiki_mode_never_indents_global_or_overview_pages_even_when_show_on_globally_enabled
    Setting.plugin_redmine_subnavigation = {
      'sidebar_mode' => 'wiki',
      'header_max_depth' => '3',
      'hide_breadcrumb' => false,
      'sticky_top_menu' => '1',
      'show_on_globally' => '1'
    }

    ['/', '/projects', '/activity', "/projects/#{@project.identifier}"].each do |path|
      get path
      assert_response :success
      assert_not_includes response.body, 'has-mini-wiki-sidebar',
                          "Expected no sidebar indentation class on #{path} in 'wiki' mode"
      assert_not_includes response.body, 'id="mini-wiki-sidebar"',
                          "Expected no sidebar element on #{path} in 'wiki' mode"
    end
  end

  def test_sticky_top_menu_not_applied_when_disabled
    Setting.plugin_redmine_subnavigation = {
      'sidebar_mode' => 'wiki',
      'header_max_depth' => '3',
      'hide_breadcrumb' => false,
      'sticky_top_menu' => false,
      'show_on_globally' => false
    }

    get '/projects'
    assert_response :success
    assert_not_includes response.body, 'mini-sidebar-sticky-top-menu'
  end

  def test_css_overrides_wrapper_overflow_for_sticky_top_menu
    css_path = File.expand_path('../../../assets/stylesheets/wiki_sidebar.css', __FILE__)
    css = File.read(css_path)

    assert_match(/body\.mini-sidebar-sticky-top-menu\s+#wrapper/, css,
                 'wiki_sidebar.css must override #wrapper overflow when mini-sidebar-sticky-top-menu is active without sidebar')
  end
end

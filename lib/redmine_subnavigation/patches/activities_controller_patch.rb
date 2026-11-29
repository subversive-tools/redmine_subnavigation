module RedmineSubnavigation
  module Patches
    module ActivitiesControllerPatch
      def self.prepended(base)
        base.etag do
          # Incorporate plugin settings into the ETag calculation
          settings = Setting.plugin_redmine_subnavigation
          if settings.is_a?(Hash)
            "redmine_subnavigation-v2-#{settings['show_on_globally']}-#{settings['sidebar_mode']}-#{settings['sticky_top_menu']}-#{settings['hide_breadcrumb']}"
          else
            "redmine_subnavigation-v2"
          end
        end
      end
    end
  end
end

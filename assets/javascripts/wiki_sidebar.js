(function () {
    let globalHandlersBound = false;
    let activeResizeSidebar = null;
    let activeResizerEl = null;

    // Global Sticky Top Menu metrics (runs on ALL pages, with or without sidebar)
    // IMPORTANT: Set layout CSS variables on document.body (never document.documentElement)
    // to avoid triggering root <html> style MutationObservers in other plugins.
    function updateTopMenuMetrics() {
        const topMenu = document.getElementById('top-menu');
        const isSticky = document.body && document.body.classList.contains('mini-sidebar-sticky-top-menu');
        const topHeight = (isSticky && topMenu) ? topMenu.offsetHeight : 0;

        if (document.body) {
            document.body.style.setProperty('--subnav-top-menu-height', topHeight + 'px');
        }
        return { isSticky, topHeight };
    }

    function updateSidebarMetrics(sidebar) {
        const { isSticky, topHeight } = updateTopMenuMetrics();
        if (!sidebar) return;

        if (isSticky) {
            sidebar.style.top = topHeight + 'px';
            sidebar.style.height = `calc(100vh - ${topHeight}px)`;
            sidebar.style.maxHeight = `calc(100vh - ${topHeight}px)`;
        } else {
            sidebar.style.top = '0px';
            sidebar.style.height = '100vh';
            sidebar.style.maxHeight = '100vh';
        }
    }

    function getLiIdentifier(li) {
        const link = li.querySelector('a');
        return link ? link.getAttribute('href') : null;
    }

    function saveExpandedState(sidebar) {
        if (!sidebar) return;
        const expandedIds = [];
        sidebar.querySelectorAll('li.expanded').forEach((li) => {
            const id = getLiIdentifier(li);
            if (id) expandedIds.push(id);
        });
        localStorage.setItem('redmine_subnavigation_expanded_nodes', JSON.stringify(expandedIds));
    }

    function restoreExpandedState(sidebar) {
        if (!sidebar) return;
        const stored = localStorage.getItem('redmine_subnavigation_expanded_nodes');
        if (!stored) return;
        try {
            const expandedIds = JSON.parse(stored);
            if (!Array.isArray(expandedIds)) return;

            const idSet = new Set(expandedIds);
            sidebar.querySelectorAll('li').forEach((li) => {
                const id = getLiIdentifier(li);
                if (id && idSet.has(id)) {
                    li.classList.add('expanded');
                    const ul = li.querySelector('ul');
                    if (ul) ul.style.display = 'block';
                }
            });
        } catch (e) {
            console.error('Failed to restore sidebar state', e);
        }
    }

    function scrollToCenterIfNeeded(sidebar, target) {
        if (!sidebar || !target) return;
        const sidebarContent = sidebar.querySelector('.mini-wiki-sidebar-content');
        if (!sidebarContent) return;

        const targetRect = target.getBoundingClientRect();
        const containerRect = sidebarContent.getBoundingClientRect();

        const isAbove = targetRect.top < containerRect.top + 10;
        const isBelow = targetRect.bottom > containerRect.bottom - 10;

        if (isAbove || isBelow) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    function highlightHeader(sidebar, anchor, clickedLink = null) {
        if (!sidebar) return;
        sidebar.querySelectorAll('a.wiki-header-link').forEach((a) => a.classList.remove('active'));
        document.querySelectorAll('.wiki-header-highlight-target').forEach((el) => el.classList.remove('wiki-header-highlight-target'));

        let activeLink = clickedLink;
        if (!activeLink && anchor) {
            activeLink = sidebar.querySelector(`a.wiki-header-link[data-anchor="${CSS.escape ? CSS.escape(anchor) : anchor}"]`);

            if (!activeLink) {
                const humanizedAnchor = anchor.replace(/[-_]/g, ' ').toLowerCase();
                const links = sidebar.querySelectorAll('a.wiki-header-link');
                for (const link of links) {
                    const text = (link.getAttribute('data-header-text') || '').toLowerCase();
                    if (text && (text === humanizedAnchor || text.includes(humanizedAnchor))) {
                        activeLink = link;
                        break;
                    }
                }
            }
        }

        if (activeLink) {
            activeLink.classList.add('active');
            if (!document.body.classList.contains('mini-wiki-sidebar-closed')) {
                scrollToCenterIfNeeded(sidebar, activeLink);
            }
        }

        if (!anchor && !activeLink) return;

        let target = null;
        if (anchor) {
            const safeAnchor = CSS.escape ? CSS.escape(anchor) : anchor;
            target = document.querySelector(`a[name="${safeAnchor}"]`);
            if (!target) target = document.getElementById(anchor);

            if (!target) {
                const allAnchors = document.getElementsByTagName('a');
                for (const a of allAnchors) {
                    if (a.name && a.name.toLowerCase() === anchor.toLowerCase()) {
                        target = a;
                        break;
                    }
                }
            }

            if (!target) {
                const candidates = document.querySelectorAll('.wiki *[id], .wiki a[name]');
                for (const el of candidates) {
                    const id = el.id || el.getAttribute('name');
                    if (id && id.toLowerCase() === anchor.toLowerCase()) {
                        target = el;
                        break;
                    }
                }
            }
        }

        if (!target && activeLink) {
            const headerText = activeLink.getAttribute('data-header-text');
            if (headerText) {
                const normalize = (str) => str.replace(/[^\w\s\u00C0-\u017F]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
                const searchNorm = normalize(headerText);

                const headers = document.querySelectorAll('.wiki h1, .wiki h2, .wiki h3, .wiki h4, .wiki h5');
                for (const h of headers) {
                    if (h.textContent.trim() === headerText || normalize(h.textContent) === searchNorm) {
                        target = h;
                        break;
                    }
                }
            }
        }

        if (target) {
            if (target.tagName === 'A') {
                if (target.nextElementSibling && /^H[1-6]$/.test(target.nextElementSibling.tagName)) {
                    target = target.nextElementSibling;
                } else if (target.parentElement && /^H[1-6]$/.test(target.parentElement.tagName)) {
                    target = target.parentElement;
                }
            }

            if (target) {
                target.classList.add('wiki-header-highlight-target');
                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }

    // Dynamic Theme & Dark Mode Synchronization
    function parseRgb(colorStr) {
        if (!colorStr) return null;
        const m = colorStr.match(/rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
        if (!m) return null;
        const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        if (a <= 0.02) return null;
        return { r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]), a };
    }

    function getLuminance(rgb) {
        if (!rgb) return 1;
        const toLinear = (c) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
    }

    function mixRgb(a, b, weight) {
        const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
        return `rgb(${clamp(a.r + (b.r - a.r) * weight)}, ${clamp(a.g + (b.g - a.g) * weight)}, ${clamp(a.b + (b.b - a.b) * weight)})`;
    }

    function getEffectiveBg(el) {
        let cur = el;
        while (cur && cur !== document.documentElement) {
            const bg = window.getComputedStyle(cur).backgroundColor;
            if (parseRgb(bg)) return bg;
            cur = cur.parentElement;
        }
        const rootBg = window.getComputedStyle(document.documentElement).backgroundColor;
        return parseRgb(rootBg) ? rootBg : 'rgb(255, 255, 255)';
    }

    const DYNAMIC_COLOR_VARS = [
        '--subnav-bg',
        '--subnav-border',
        '--subnav-text',
        '--subnav-hover-bg',
        '--subnav-hover-text',
        '--subnav-active-bg',
        '--subnav-active-text',
        '--subnav-icon',
        '--subnav-folder',
        '--subnav-resizer-hover',
        '--subnav-toggle-icon',
        '--subnav-toggle-icon-hover',
        '--subnav-toggle-bg-closed',
        '--subnav-toggle-icon-closed',
        '--subnav-header-text',
        '--subnav-header-hover-bg',
        '--subnav-highlight-color'
    ];

    function applyDynamicThemeStyles(sidebar) {
        if (!sidebar) return;

        // A. Sync icon metrics with .contextual icons (Edit / Watch) & font-size with #project-jump dropdown
        const refIcon = document.querySelector('#content > .contextual a.icon svg.icon-svg, .contextual a.icon svg.icon-svg, a.icon svg.icon-svg.s18');
        if (refIcon) {
            const csIcon = window.getComputedStyle(refIcon);
            const iconW = parseFloat(csIcon.width);
            const iconStroke = parseFloat(csIcon.strokeWidth);
            if (iconW >= 10 && iconW <= 28) {
                sidebar.style.setProperty('--subnav-icon-size', csIcon.width);
            }
            if (iconStroke >= 0.75 && iconStroke <= 3) {
                sidebar.style.setProperty('--subnav-icon-stroke', String(iconStroke));
            }
        }

        let foundHoverRule = null;
        let foundFontRule = null;

        const jumpItem = document.querySelector(
            '#project-jump .drdn-items.projects > a, #project-jump .drdn-items > a, #project-jump .drdn-trigger'
        );
        if (jumpItem) {
            const computedFontSize = window.getComputedStyle(jumpItem).fontSize;
            if (computedFontSize) {
                sidebar.style.setProperty('--subnav-font-size', computedFontSize);
            }
        }

        try {
            for (const sheet of document.styleSheets) {
                try {
                    const rules = sheet.cssRules || sheet.rules;
                    if (!rules) continue;

                    for (const rule of rules) {
                        if (!rule.selectorText) continue;

                        if (rule.selectorText.includes('#project-jump') &&
                            rule.selectorText.includes('.drdn-items') &&
                            rule.selectorText.includes('a:hover')) {
                            foundHoverRule = rule;
                        }

                        if (!jumpItem &&
                            rule.selectorText.includes('#project-jump') &&
                            rule.selectorText.includes('.drdn-items') &&
                            !rule.selectorText.includes(':hover') &&
                            !rule.selectorText.includes(':focus') &&
                            !rule.selectorText.includes('strong') &&
                            !rule.selectorText.includes('::') &&
                            rule.style &&
                            rule.style.fontSize) {
                            foundFontRule = rule;
                        }
                    }
                } catch (e) {
                    // Cross-origin stylesheet
                }
            }
        } catch (e) {
            console.warn('[Subnav] Error iterating stylesheets:', e);
        }

        if (!jumpItem) {
            if (foundFontRule && foundFontRule.style.fontSize) {
                sidebar.style.setProperty('--subnav-font-size', foundFontRule.style.fontSize);
            } else if (document.body) {
                const bodyFontSize = window.getComputedStyle(document.body).fontSize;
                if (bodyFontSize) {
                    sidebar.style.setProperty('--subnav-font-size', bodyFontSize);
                }
            }
        }

        // B. Native CSS token fast-path (e.g. UZH theme light/dark/accent tokens)
        const rootStyles = window.getComputedStyle(document.documentElement);
        const hasUzhTokens = Boolean(rootStyles.getPropertyValue('--uzh-grey-light').trim());
        if (hasUzhTokens) {
            DYNAMIC_COLOR_VARS.forEach((v) => sidebar.style.removeProperty(v));
            const isUzhDark = document.documentElement.getAttribute('data-uzh-dark') === 'true';
            sidebar.classList.toggle('subnav-dark', isUzhDark);
            return;
        }

        // C. Generic Theme & Dark Mode Sampling (Redmine 4–7 & third-party themes)
        const host = document.getElementById('main') || document.body;
        const existingSidebar = document.getElementById('sidebar');
        let probeSidebar = existingSidebar;
        let tempProbe = null;

        if (!probeSidebar || window.getComputedStyle(probeSidebar).display === 'none') {
            tempProbe = document.createElement('div');
            tempProbe.id = 'sidebar';
            tempProbe.style.cssText = 'position:absolute !important; visibility:hidden !important; pointer-events:none !important; display:block !important; left:-9999px !important; width:240px !important;';
            host.appendChild(tempProbe);
            probeSidebar = tempProbe;
        }

        const probeH3 = document.createElement('h3');
        const probeSelected = document.createElement('a');
        probeSelected.className = 'selected';
        probeSelected.href = '#';
        probeSidebar.appendChild(probeH3);
        probeSidebar.appendChild(probeSelected);

        try {
            const csSidebar = window.getComputedStyle(probeSidebar);
            const csH3 = window.getComputedStyle(probeH3);
            const csSelected = window.getComputedStyle(probeSelected);
            const contentEl = document.getElementById('content') || document.body;
            const csContent = window.getComputedStyle(contentEl);

            const sidebarBg = getEffectiveBg(probeSidebar);
            const sidebarRgb = parseRgb(sidebarBg) || { r: 246, g: 246, b: 246, a: 1 };
            const isDark = getLuminance(sidebarRgb) < 0.35;
            sidebar.classList.toggle('subnav-dark', isDark);

            sidebar.style.setProperty('--subnav-bg', sidebarBg);

            const borderLeftWidth = parseFloat(csSidebar.borderLeftWidth) || 0;
            const borderCol = borderLeftWidth > 0 && parseRgb(csSidebar.borderLeftColor)
                ? csSidebar.borderLeftColor
                : mixRgb(sidebarRgb, isDark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 }, 0.14);
            sidebar.style.setProperty('--subnav-border', borderCol);

            const textCol = csContent.color || (isDark ? '#EAECF0' : '#333333');
            const textRgb = parseRgb(textCol) || (isDark ? { r: 234, g: 236, b: 240 } : { r: 51, g: 51, b: 51 });
            sidebar.style.setProperty('--subnav-text', textCol);

            const mutedCol = parseRgb(csH3.color) ? csH3.color : mixRgb(textRgb, sidebarRgb, 0.38);
            const iconCol = mixRgb(textRgb, sidebarRgb, 0.48);
            sidebar.style.setProperty('--subnav-folder', mutedCol);
            sidebar.style.setProperty('--subnav-header-text', mutedCol);
            sidebar.style.setProperty('--subnav-icon', iconCol);
            sidebar.style.setProperty('--subnav-toggle-icon', iconCol);
            sidebar.style.setProperty('--subnav-toggle-icon-closed', mutedCol);
            sidebar.style.setProperty('--subnav-toggle-icon-hover', textCol);

            let activeBg = parseRgb(csSelected.backgroundColor) ? csSelected.backgroundColor : null;
            let activeText = csSelected.color || textCol;

            if (!activeBg && foundHoverRule) {
                const ruleBg = foundHoverRule.style.backgroundColor;
                const ruleCol = foundHoverRule.style.color;
                if (ruleBg && ruleBg !== 'transparent' && ruleBg !== 'initial') activeBg = ruleBg;
                if (ruleCol && ruleCol !== 'initial') activeText = ruleCol;
            }

            if (activeBg) {
                sidebar.style.setProperty('--subnav-active-bg', activeBg);
                sidebar.style.setProperty('--subnav-active-text', activeText);

                const activeRgb = parseRgb(activeBg);
                if (activeRgb) {
                    const hoverBg = mixRgb(sidebarRgb, activeRgb, isDark ? 0.45 : 0.38);
                    const hoverRgb = parseRgb(hoverBg);
                    const activeTextRgb = parseRgb(activeText);
                    const hoverNeedsDarkText = hoverRgb && getLuminance(hoverRgb) > 0.45 && activeTextRgb && getLuminance(activeTextRgb) > 0.7;
                    const hoverText = hoverNeedsDarkText ? textCol : activeText;

                    sidebar.style.setProperty('--subnav-hover-bg', hoverBg);
                    sidebar.style.setProperty('--subnav-hover-text', hoverText);
                    sidebar.style.setProperty('--subnav-header-hover-bg', hoverBg);
                    sidebar.style.setProperty('--subnav-toggle-bg-closed', hoverBg);
                    sidebar.style.setProperty('--subnav-resizer-hover', mixRgb(activeRgb, isDark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 }, 0.15));
                }
            } else {
                const fallbackHover = mixRgb(sidebarRgb, textRgb, isDark ? 0.12 : 0.08);
                const fallbackActive = mixRgb(sidebarRgb, textRgb, isDark ? 0.2 : 0.14);
                sidebar.style.setProperty('--subnav-hover-bg', fallbackHover);
                sidebar.style.setProperty('--subnav-hover-text', textCol);
                sidebar.style.setProperty('--subnav-active-bg', fallbackActive);
                sidebar.style.setProperty('--subnav-active-text', textCol);
                sidebar.style.setProperty('--subnav-header-hover-bg', fallbackHover);
                sidebar.style.setProperty('--subnav-toggle-bg-closed', fallbackActive);
            }
        } finally {
            probeH3.remove();
            probeSelected.remove();
            if (tempProbe) tempProbe.remove();
        }
    }

    function getThemeSignature() {
        const root = document.documentElement;
        const rootStyle = (root.getAttribute('style') || '').replace(/--(subnav|rc)-[^;]+;?/g, '').trim();
        const bodyClass = document.body
            ? document.body.className.replace(/\b(mini-wiki-sidebar-closed|no-select|no-transition)\b/g, '').trim()
            : '';
        return [
            root.className,
            root.getAttribute('data-uzh-dark'),
            root.getAttribute('data-theme'),
            root.getAttribute('data-color-mode'),
            root.getAttribute('data-color-scheme'),
            root.getAttribute('data-bs-theme'),
            rootStyle,
            bodyClass
        ].join('|');
    }

    let lastThemeSignature = '';
    let themeSyncQueued = false;

    function scheduleThemeSync(force = false) {
        if (!force) {
            const sig = getThemeSignature();
            if (sig === lastThemeSignature) return;
            lastThemeSignature = sig;
        }
        if (themeSyncQueued) return;
        themeSyncQueued = true;
        requestAnimationFrame(() => {
            themeSyncQueued = false;
            lastThemeSignature = getThemeSignature();
            const currentSidebar = document.getElementById('mini-wiki-sidebar');
            if (currentSidebar) {
                applyDynamicThemeStyles(currentSidebar);
            }
        });
    }

    window.toggleWikiSidebar = function () {
        const currentSidebar = document.getElementById('mini-wiki-sidebar');
        if (!currentSidebar || !document.body) return;

        document.body.classList.toggle('mini-wiki-sidebar-closed');
        const isNowClosed = document.body.classList.contains('mini-wiki-sidebar-closed');
        localStorage.setItem('redmine_mini_wiki_sidebar_closed', isNowClosed);

        if (!isNowClosed) {
            const stored = localStorage.getItem('redmine_mini_wiki_sidebar_width');
            const w = stored ? stored + 'px' : '280px';
            currentSidebar.style.width = w;
            currentSidebar.style.minWidth = w;
            document.body.style.setProperty('--subnav-current-width', w);
        } else {
            document.body.style.setProperty('--subnav-current-width', '20px');
        }
    };

    function bindGlobalHandlersOnce() {
        if (globalHandlersBound) return;
        globalHandlersBound = true;

        window.addEventListener('resize', function () {
            const currentSidebar = document.getElementById('mini-wiki-sidebar');
            if (currentSidebar) {
                updateSidebarMetrics(currentSidebar);
            } else {
                updateTopMenuMetrics();
            }
        });

        document.addEventListener('mousemove', function (e) {
            if (!activeResizeSidebar) return;
            const sidebarRect = activeResizeSidebar.getBoundingClientRect();
            let newWidth = e.clientX - sidebarRect.left;
            if (newWidth < 150) newWidth = 150;
            if (newWidth > 600) newWidth = 600;
            activeResizeSidebar.style.width = newWidth + 'px';
            activeResizeSidebar.style.minWidth = newWidth + 'px';
            if (document.body) {
                document.body.style.setProperty('--subnav-current-width', newWidth + 'px');
            }
        });

        document.addEventListener('mouseup', function () {
            if (!activeResizeSidebar) return;
            const resizedSidebar = activeResizeSidebar;
            activeResizeSidebar = null;
            if (activeResizerEl) {
                activeResizerEl.classList.remove('resizing');
                activeResizerEl = null;
            }
            resizedSidebar.classList.remove('resizing-active');
            document.body.style.cursor = '';
            document.body.classList.remove('no-select');
            if (!document.body.classList.contains('mini-wiki-sidebar-closed')) {
                const finalWidth = parseInt(resizedSidebar.style.width, 10);
                if (!isNaN(finalWidth)) {
                    localStorage.setItem('redmine_mini_wiki_sidebar_width', finalWidth);
                    document.body.style.setProperty('--subnav-current-width', finalWidth + 'px');
                }
            }
        });

        const themeObserver = new MutationObserver(() => scheduleThemeSync(false));
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'style', 'data-uzh-dark', 'data-theme', 'data-color-mode', 'data-color-scheme', 'data-bs-theme']
        });
        if (document.body) {
            themeObserver.observe(document.body, {
                attributes: true,
                attributeFilter: ['class', 'data-theme', 'data-color-mode', 'data-color-scheme', 'data-bs-theme']
            });
        }
        if (window.matchMedia) {
            const mq = window.matchMedia('(prefers-color-scheme: dark)');
            if (typeof mq.addEventListener === 'function') {
                mq.addEventListener('change', () => scheduleThemeSync(true));
            }
        }
    }

    function bindSidebarElementOnce(sidebar) {
        if (sidebar.dataset.subnavBound === '1') return;
        sidebar.dataset.subnavBound = '1';

        let resizer = sidebar.querySelector('.mini-wiki-sidebar-resizer');
        if (!resizer) {
            resizer = document.createElement('div');
            resizer.className = 'mini-wiki-sidebar-resizer';
            sidebar.appendChild(resizer);
        }

        resizer.addEventListener('mousedown', function (e) {
            e.preventDefault();
            activeResizeSidebar = sidebar;
            activeResizerEl = resizer;
            resizer.classList.add('resizing');
            sidebar.classList.add('resizing-active');
            document.body.style.cursor = 'col-resize';
            document.body.classList.add('no-select');
        });

        const contentDiv = sidebar.querySelector('.mini-wiki-sidebar-content');
        if (contentDiv) {
            let scrollTimeout;
            contentDiv.addEventListener('scroll', function () {
                if (scrollTimeout) clearTimeout(scrollTimeout);
                scrollTimeout = setTimeout(function () {
                    localStorage.setItem('redmine_subnavigation_scroll_top', contentDiv.scrollTop);
                }, 100);
            });
        }

        sidebar.addEventListener('click', function (e) {
            const link = e.target.closest('a.wiki-header-link');
            if (link) {
                const anchor = link.getAttribute('data-anchor');
                highlightHeader(sidebar, anchor, link);
            }
        });

        sidebar.addEventListener('click', function (e) {
            const icon = e.target.closest('.expand-icon');
            if (!icon) return;
            e.preventDefault();
            e.stopPropagation();

            const li = icon.closest('li');
            if (!li) return;

            const isExpanding = !li.classList.contains('expanded');

            if (e.altKey) {
                li.querySelectorAll('li').forEach((childLi) => {
                    if (childLi.querySelector('ul') || childLi.querySelector('.expand-icon')) {
                        const childUl = childLi.querySelector('ul');
                        if (isExpanding) {
                            childLi.classList.add('expanded');
                            if (childUl) childUl.style.display = 'block';
                        } else {
                            childLi.classList.remove('expanded');
                            if (childUl) childUl.style.display = 'none';
                        }
                    }
                });
            }

            li.classList.toggle('expanded');
            const childrenUl = li.querySelector('ul');
            if (childrenUl) {
                childrenUl.style.display = li.classList.contains('expanded') ? 'block' : 'none';
            }

            saveExpandedState(sidebar);
        });

        sidebar.querySelectorAll('li').forEach((li) => {
            const isTopLevel = li.parentElement &&
                li.parentElement.parentElement &&
                li.parentElement.parentElement.classList.contains('mini-wiki-sidebar-content');
            if (isTopLevel) {
                li.classList.add('expanded');
            }
        });
    }

    function cleanupNoSidebarState() {
        if (document.body) {
            document.body.classList.remove(
                'has-mini-wiki-sidebar',
                'mini-wiki-sidebar-closed',
                'mini-sidebar-mode-wiki',
                'mini-sidebar-mode-project_wiki',
                'mini-sidebar-hide-breadcrumb',
                'no-transition'
            );
            document.body.style.removeProperty('--subnav-current-width');
        }
    }

    function initWikiSidebar() {
        bindGlobalHandlersOnce();
        updateTopMenuMetrics();

        const sidebar = document.getElementById('mini-wiki-sidebar');
        if (!sidebar) {
            cleanupNoSidebarState();
            return;
        }

        // 1. Ensure sidebar is mounted directly inside #wrapper before #header
        const wrapper = document.getElementById('wrapper');
        const header = document.getElementById('header');
        if (wrapper && sidebar.parentElement !== wrapper) {
            if (header && header.parentElement === wrapper) {
                wrapper.insertBefore(sidebar, header);
            } else {
                wrapper.prepend(sidebar);
            }
        }

        // Ensure body layout class is present (e.g. after PJAX navigation onto Wiki tab)
        document.body.classList.add('has-mini-wiki-sidebar');

        // 2. Restore open/closed & width state
        let isClosed = localStorage.getItem('redmine_mini_wiki_sidebar_closed') === 'true';
        if (document.body.classList.contains('action-edit') || document.body.classList.contains('action-update')) {
            isClosed = true;
        }
        const storedWidth = localStorage.getItem('redmine_mini_wiki_sidebar_width');

        updateSidebarMetrics(sidebar);
        sidebar.classList.add('no-transition');

        try {
            bindSidebarElementOnce(sidebar);
            restoreExpandedState(sidebar);

            if (isClosed) {
                document.body.classList.add('mini-wiki-sidebar-closed');
                document.body.style.setProperty('--subnav-current-width', '20px');
            } else {
                document.body.classList.remove('mini-wiki-sidebar-closed');
                const w = storedWidth ? storedWidth + 'px' : '280px';
                sidebar.style.width = w;
                sidebar.style.minWidth = w;
                document.body.style.setProperty('--subnav-current-width', w);
            }

            // 3. Highlight current page node & expand ancestors
            sidebar.querySelectorAll('a.wiki-page-link.active, a.wiki-header-link.active').forEach((a) => {
                a.classList.remove('active');
            });

            const currentPath = decodeURIComponent(window.location.pathname);
            const links = sidebar.querySelectorAll('a.wiki-page-link');
            let activePageLink = null;

            for (const link of links) {
                const hrefPath = decodeURIComponent(link.getAttribute('href'));
                if (hrefPath === currentPath) {
                    activePageLink = link;
                    break;
                }
            }

            if (!activePageLink) {
                if (currentPath.endsWith('/wiki')) {
                    for (const link of links) {
                        const hrefPath = decodeURIComponent(link.getAttribute('href'));
                        if (hrefPath === currentPath + '/Wiki' || hrefPath === currentPath + '/index') {
                            activePageLink = link;
                            break;
                        }
                    }
                    if (!activePageLink && links.length > 0) {
                        activePageLink = links[0];
                    }
                }

                if (!activePageLink && currentPath.endsWith('/Wiki')) {
                    const basePath = currentPath.substring(0, currentPath.length - 5);
                    for (const link of links) {
                        const hrefPath = decodeURIComponent(link.getAttribute('href'));
                        if (hrefPath === basePath) {
                            activePageLink = link;
                            break;
                        }
                    }
                }
            }

            if (activePageLink) {
                activePageLink.classList.add('active');
                const currentLi = activePageLink.closest('li');
                if (currentLi) {
                    let parent = currentLi;
                    while (parent && parent !== sidebar) {
                        if (parent.tagName === 'LI') {
                            parent.classList.add('expanded');
                            const ul = parent.querySelector('ul');
                            if (ul) ul.style.display = 'block';
                        }
                        parent = parent.parentElement;
                    }
                }
            } else {
                const pathParts = currentPath.split('/');
                const projectsIndex = pathParts.indexOf('projects');

                if (projectsIndex !== -1 && pathParts.length > projectsIndex + 1) {
                    const projectIdentifier = pathParts[projectsIndex + 1];
                    const isWiki = pathParts.includes('wiki');

                    if (!isWiki) {
                        const projectLinks = sidebar.querySelectorAll('a.wiki-page-link.type-project');
                        for (const link of projectLinks) {
                            const href = link.getAttribute('href');
                            if (href && href.includes(`/projects/${projectIdentifier}`)) {
                                link.classList.add('active');
                                const currentLi = link.closest('li');
                                if (currentLi) {
                                    let parent = currentLi;
                                    while (parent && parent !== sidebar) {
                                        if (parent.tagName === 'LI') {
                                            parent.classList.add('expanded');
                                            const ul = parent.querySelector('ul');
                                            if (ul) ul.style.display = 'block';
                                        }
                                        parent = parent.parentElement;
                                    }
                                }
                                break;
                            }
                        }
                    }
                }
            }

            saveExpandedState(sidebar);

            // 4. Restore scroll position
            const savedScrollTop = localStorage.getItem('redmine_subnavigation_scroll_top');
            const contentDiv = sidebar.querySelector('.mini-wiki-sidebar-content');
            if (savedScrollTop && contentDiv) {
                contentDiv.scrollTop = parseInt(savedScrollTop, 10);
            }

            if (activePageLink && !isClosed) {
                setTimeout(() => scrollToCenterIfNeeded(sidebar, activePageLink), 100);
            }

            // 5. Initial hash check
            if (window.location.hash) {
                try {
                    const anchor = decodeURIComponent(window.location.hash.substring(1));
                    highlightHeader(sidebar, anchor);
                } catch (e) {
                    console.error(e);
                }
            }

            // 6. Sync theme & dark mode
            lastThemeSignature = getThemeSignature();
            applyDynamicThemeStyles(sidebar);
        } finally {
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    sidebar.classList.remove('no-transition');
                    if (document.body) document.body.classList.remove('no-transition');
                });
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initWikiSidebar);
    } else {
        initWikiSidebar();
    }

    // Re-initialize cleanly on PJAX / Turbo tab switches (deduplicated when both fire together)
    let lastNavHandledAt = 0;
    function handleDynamicPageLoad() {
        const now = Date.now();
        if (now - lastNavHandledAt < 50) return;
        lastNavHandledAt = now;
        initWikiSidebar();
    }

    document.addEventListener('redmine:pjax:load', handleDynamicPageLoad);
    document.addEventListener('turbo:load', handleDynamicPageLoad);
    document.addEventListener('pjax:end', handleDynamicPageLoad);
})();

// ==UserScript==
// @name         M3U8 下载助手（注入下载面板）
// @namespace    https://github.com/evansrrr/m3u8-dl
// @version      1.0.0
// @description  在视频页面嗅探 m3u8 与直链 MP4，一键打开 M3U8 下载器的注入面板，在源站同源上下文下载
// @match        *://*/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

// 用法：
// 1. 先把本工具部署到 http(s)（本地 `python -m http.server 4173` 也可以）
// 2. 修改下面的 TOOL_BASE 为工具地址（末尾带 /）
// 3. 把本文件拖进 Tampermonkey / Violentmonkey 安装
// 打开任意视频页后，右下角出现「M3U8 ↓」按钮，点击即可打开注入面板并自动填入最近的播放地址。
(function () {
    'use strict';

    // ===== 部署后改成你的工具地址，末尾保留斜杠 =====
    var TOOL_BASE = 'http://127.0.0.1:4173/';
    var INJECT_VERSION = '202612310001';

    // 在工具页自身运行会重复注入，直接跳过
    try {
        if (location.href.indexOf(TOOL_BASE) === 0) return;
    } catch (e) { /* ignore */ }

    var MAX_ITEMS = 8;
    var found = []; // [{ url, kind }]
    var badge = null;
    var panelOpened = false;
    var renderScheduled = false;

    function looksLikeM3u8(url) {
        var text = String(url || '');
        if (!/^https?:|^\/\//i.test(text)) return false;
        return /\.m3u8(\?|#|$)/i.test(text)
            || /\/m3u8(?:\/|\?|#|$)/i.test(text)
            || /[?&](?:format|type|ext)=m3u8(?:&|$)/i.test(text);
    }

    function looksLikeMp4(url) {
        var text = String(url || '');
        if (!/^https?:|^\/\//i.test(text)) return false;
        if (looksLikeM3u8(text)) return false;
        return /\.mp4(\?|#|$)/i.test(text)
            || /[?&](?:format|type|ext)=mp4(?:&|$)/i.test(text);
    }

    function remember(url) {
        var kind = looksLikeM3u8(url) ? 'm3u8' : (looksLikeMp4(url) ? 'mp4' : '');
        if (!kind) return;
        var absolute;
        try {
            absolute = new URL(url, location.href).href;
        } catch (e) {
            return;
        }
        for (var i = 0; i < found.length; i++) {
            if (found[i].url === absolute) {
                found.splice(i, 1);
                break;
            }
        }
        found.unshift({ url: absolute, kind: kind });
        if (found.length > MAX_ITEMS) found.length = MAX_ITEMS;
        scheduleRender();
    }

    // document-start 阶段 body 还不存在，等它出现后再挂按钮
    function scheduleRender() {
        if (renderScheduled) return;
        renderScheduled = true;
        setTimeout(function () {
            renderScheduled = false;
            renderBadge();
        }, 60);
    }

    function ensureBadge() {
        if (badge || !document.body) return badge;
        badge = document.createElement('div');
        badge.id = 'm3u8-dl-userscript-badge';
        badge.textContent = 'M3U8 ↓';
        badge.title = '点击打开 M3U8 注入下载面板';
        badge.style.cssText = [
            'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483646',
            'padding:8px 12px', 'border-radius:999px', 'background:#1a1a1a', 'color:#fff',
            'font:600 12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
            'cursor:pointer', 'box-shadow:0 6px 18px rgba(0,0,0,.28)', 'user-select:none',
            'border:1px solid rgba(255,255,255,.18)'
        ].join(';');
        badge.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            if (found[0]) openPanel(found[0].url);
        });
        document.body.appendChild(badge);
        return badge;
    }

    function renderBadge() {
        if (panelOpened) return;
        if (!found.length) return;
        var el = ensureBadge();
        if (!el) return;
        el.textContent = (found[0].kind === 'mp4' ? 'MP4 ↓' : 'M3U8 ↓') + ' ' + found.length;
        el.style.display = '';
    }

    function openPanel(url) {
        window.__M3U8_BASE__ = TOOL_BASE;
        window.__M3U8_SEED_URL__ = url;

        function markOpened() {
            panelOpened = true;
            if (badge) badge.style.display = 'none';
            if (window.__m3u8InjectV2Open__) window.__m3u8InjectV2Open__(url);
        }

        if (window.__m3u8InjectV2Open__) {
            markOpened();
            return;
        }
        if (window.__m3u8InjectLoaderPending__) return;
        window.__m3u8InjectLoaderPending__ = true;

        var script = document.createElement('script');
        script.src = TOOL_BASE + 'inject.js?v=' + INJECT_VERSION;
        script.onload = function () {
            window.__m3u8InjectLoaderPending__ = false;
            if (window.__m3u8InjectV2Open__) {
                markOpened();
            } else {
                window.__m3u8InjectLoaderPending__ = false;
                if (badge) badge.textContent = '注入失败（请检查 TOOL_BASE）';
            }
        };
        script.onerror = function () {
            window.__m3u8InjectLoaderPending__ = false;
            if (badge) badge.textContent = '注入失败（请检查 TOOL_BASE）';
        };
        (document.head || document.documentElement).appendChild(script);
    }

    function hookNetwork() {
        try {
            var originalFetch = window.fetch;
            if (typeof originalFetch === 'function') {
                window.fetch = function (input) {
                    try {
                        var target = typeof input === 'string' ? input : (input && input.url);
                        remember(target);
                    } catch (e) { /* ignore */ }
                    return originalFetch.apply(this, arguments);
                };
            }
        } catch (e) { /* ignore */ }

        try {
            var XHR = window.XMLHttpRequest;
            if (XHR && XHR.prototype && XHR.prototype.open) {
                var originalOpen = XHR.prototype.open;
                XHR.prototype.open = function (method, url) {
                    try { remember(url); } catch (e) { /* ignore */ }
                    return originalOpen.apply(this, arguments);
                };
            }
        } catch (e) { /* ignore */ }
    }

    function scanVideos() {
        try {
            var nodes = document.querySelectorAll('video, video source, source');
            for (var i = 0; i < nodes.length; i++) {
                var node = nodes[i];
                if (node.currentSrc) remember(node.currentSrc);
                if (node.src) remember(node.src);
            }
        } catch (e) { /* ignore */ }
    }

    hookNetwork();
    scanVideos();
    setInterval(scanVideos, 2000);
    // body 出现后把已发现的地址渲染出来
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { scheduleRender(); scanVideos(); });
    } else {
        scheduleRender();
    }
})();

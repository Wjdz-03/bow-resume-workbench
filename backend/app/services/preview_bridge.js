/* workbench-preview-bridge: injected ONLY in mode="preview", never exported */
(function () {
  "use strict";

  var SOURCE_PREVIEW = "resume-workbench-preview";
  var SOURCE_HOST = "resume-workbench-host";
  var selectedEl = null;
  var flashTimer = null;
  var qaRaf = null;

  function mmToPx(mm) {
    return (mm * 96) / 25.4;
  }

  function hasDirectText(el) {
    for (var i = 0; i < el.childNodes.length; i += 1) {
      var node = el.childNodes[i];
      if (node.nodeType === 3 && node.textContent && node.textContent.trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  function isVisibleContentElement(el) {
    var style = window.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.position === "fixed"
    ) {
      return false;
    }
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return false;
    }
    var tag = el.tagName;
    if (tag === "IMG" || tag === "SVG" || tag === "CANVAS" || tag === "TABLE") {
      return true;
    }
    return hasDirectText(el);
  }

  function measureAsuSheets(sheets) {
    var printableHeight = mmToPx(282);
    var isContinuous =
      (document.body.dataset && document.body.dataset.pageMode === "continuous") ||
      document.body.getAttribute("data-page-mode") === "continuous";
    var pages = [];
    for (var i = 0; i < sheets.length; i += 1) {
      var sheet = sheets[i];
      var root = sheet.querySelector(':scope > [contenteditable="true"]') || sheet;
      var rootStyle = window.getComputedStyle(root);
      var rootRect = root.getBoundingClientRect();
      var padTop = parseFloat(rootStyle.paddingTop) || 0;
      var padBottom = parseFloat(rootStyle.paddingBottom) || 0;
      var contentTop = rootRect.top + padTop;
      var available = printableHeight;
      if (isContinuous) {
        var contentBottom = rootRect.bottom - padBottom;
        var measured = contentBottom - contentTop;
        available = measured > 0 ? measured : printableHeight;
      }

      var all = root.querySelectorAll("*");
      var lastBottom = contentTop;
      for (var j = 0; j < all.length; j += 1) {
        var el = all[j];
        if (!isVisibleContentElement(el)) continue;
        var b = el.getBoundingClientRect().bottom;
        if (b > lastBottom) lastBottom = b;
      }

      var used = Math.max(0, lastBottom - contentTop);
      var fill = available > 0 ? Math.round((used / available) * 100) : 0;
      var overflowPx = Math.max(0, Math.round(used - available));

      pages.push({ page: i + 1, fill: fill, overflowPx: overflowPx });
    }
    return pages;
  }

  function measureClassicPage(pageEl) {
    var isCentered =
      document.body.classList.contains("variant-centered") &&
      !document.body.classList.contains("variant-two-page");
    var pageContentPx = mmToPx(isCentered ? 282 : 277);
    var segments = [[]];
    var children = pageEl.children;
    for (var i = 0; i < children.length; i += 1) {
      var child = children[i];
      if (child.classList && child.classList.contains("page-break")) {
        if (segments[segments.length - 1].length > 0) {
          segments.push([]);
        }
        continue;
      }
      segments[segments.length - 1].push(child);
    }

    var pages = [];
    for (var s = 0; s < segments.length; s += 1) {
      var seg = segments[s];
      if (seg.length === 0) continue;
      var minTop = Infinity;
      var maxBottom = -Infinity;

      for (var k = 0; k < seg.length; k += 1) {
        var block = seg[k];
        if (isVisibleContentElement(block)) {
          var br = block.getBoundingClientRect();
          if (br.top < minTop) minTop = br.top;
          if (br.bottom > maxBottom) maxBottom = br.bottom;
        }
        var descendants = block.querySelectorAll("*");
        for (var d = 0; d < descendants.length; d += 1) {
          var el = descendants[d];
          if (!isVisibleContentElement(el)) continue;
          var r = el.getBoundingClientRect();
          if (r.top < minTop) minTop = r.top;
          if (r.bottom > maxBottom) maxBottom = r.bottom;
        }
      }

      var used = minTop === Infinity ? 0 : Math.max(0, maxBottom - minTop);
      var fill = pageContentPx > 0 ? Math.round((used / pageContentPx) * 100) : 0;
      var overflowPx = Math.max(0, Math.round(used - pageContentPx));
      pages.push({ page: pages.length + 1, fill: fill, overflowPx: overflowPx });
    }
    if (pages.length === 0) {
      pages.push({ page: 1, fill: 0, overflowPx: 0 });
    }
    return pages;
  }

  function postQaMetrics() {
    var pages = [];
    var sheets = document.querySelectorAll("main.sheet");
    if (sheets.length > 0) {
      pages = measureAsuSheets(sheets);
    } else {
      var classicPage = document.querySelector("main.resume-page");
      if (classicPage) {
        pages = measureClassicPage(classicPage);
      }
    }
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        { source: SOURCE_PREVIEW, type: "qa-metrics", pages: pages },
        "*"
      );
    }
  }

  function scheduleQaMetrics() {
    if (qaRaf !== null) {
      window.cancelAnimationFrame(qaRaf);
    }
    qaRaf = window.requestAnimationFrame(function () {
      qaRaf = null;
      postQaMetrics();
    });
  }

  function setSelected(el) {
    if (selectedEl && selectedEl !== el) {
      selectedEl.classList.remove("wb-selected");
    }
    selectedEl = el;
    if (selectedEl) {
      selectedEl.classList.add("wb-selected");
    }
  }

  function findNodeElement(nodeId) {
    var nodes = document.querySelectorAll("[data-node-id]");
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getAttribute("data-node-id") === nodeId) {
        return nodes[i];
      }
    }
    return null;
  }

  function handleClick(event) {
    var target = event.target;
    if (!target || typeof target.closest !== "function") return;
    var anchor = target.closest("a");
    if (anchor) {
      event.preventDefault();
    }
    var nodeEl = target.closest("[data-node-id]");
    if (!nodeEl) return;

    setSelected(nodeEl);
    var rect = nodeEl.getBoundingClientRect();
    var payload = {
      source: SOURCE_PREVIEW,
      type: "node-select",
      nodeId: nodeEl.getAttribute("data-node-id"),
      claimId: nodeEl.getAttribute("data-claim-id") || null,
      text: (nodeEl.innerText || nodeEl.textContent || "").trim(),
      rect: {
        top: Math.round(rect.top),
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        bottom: Math.round(rect.bottom),
        right: Math.round(rect.right),
      },
    };
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*");
    }
  }

  function handleMessage(event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.source !== SOURCE_HOST) return;
    if (data.type === "highlight-node" && data.nodeId) {
      var el = findNodeElement(String(data.nodeId));
      if (!el) return;
      setSelected(el);
      if (typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      el.classList.remove("wb-flash");
      void el.offsetWidth;
      el.classList.add("wb-flash");
      if (flashTimer !== null) {
        window.clearTimeout(flashTimer);
      }
      flashTimer = window.setTimeout(function () {
        el.classList.remove("wb-flash");
        flashTimer = null;
      }, 1600);
    } else if (data.type === "request-qa") {
      scheduleQaMetrics();
    }
  }

  document.addEventListener("click", handleClick, true);
  window.addEventListener("message", handleMessage);
  window.addEventListener("load", scheduleQaMetrics);

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(scheduleQaMetrics).catch(function () {});
  }

  if (typeof window.ResizeObserver === "function") {
    var observer = new window.ResizeObserver(scheduleQaMetrics);
    if (document.body) {
      observer.observe(document.body);
    }
    var mainEl = document.querySelector("main");
    if (mainEl) {
      observer.observe(mainEl);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleQaMetrics);
  } else {
    scheduleQaMetrics();
  }
})();

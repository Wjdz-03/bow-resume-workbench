/* workbench-preview-bridge: injected ONLY in mode="preview", never exported */
(function () {
  "use strict";

  var SOURCE_PREVIEW = "resume-workbench-preview";
  var SOURCE_HOST = "resume-workbench-host";
  var MIN_ONE_PAGE_SCALE = 0.68;
  var selectedEl = null;
  var flashTimer = null;
  var qaRaf = null;
  var lastOnePageKey = "";
  var lastOnePageMetric = null;

  function mmToPx(mm) {
    return (mm * 96) / 25.4;
  }

  function hasDirectText(el) {
    if (!el.childNodes) return false;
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
    if (
      tag === "IMG" ||
      tag === "SVG" ||
      tag === "CANVAS" ||
      tag === "TABLE" ||
      tag === "ASIDE"
    ) {
      return true;
    }
    if (tag === "SECTION" && (parseFloat(style.paddingBottom) || 0) > 0) {
      return true;
    }
    return hasDirectText(el);
  }

  function isStrictOnePageElement(el) {
    if (!el) return false;
    if (el.dataset && el.dataset.onePage === "true") return true;
    if (typeof el.getAttribute === "function" && el.getAttribute("data-one-page") === "true") {
      return true;
    }
    return false;
  }

  function setAttrOrRemove(el, attrName, dataKey, value) {
    if (value !== null && value !== undefined && value !== "") {
      if (typeof el.setAttribute === "function") {
        el.setAttribute(attrName, String(value));
      } else if (el.dataset) {
        el.dataset[dataKey] = String(value);
      }
      if (el.dataset) {
        el.dataset[dataKey] = String(value);
      }
    } else {
      if (typeof el.removeAttribute === "function") {
        el.removeAttribute(attrName);
      }
      if (el.dataset && dataKey in el.dataset) {
        delete el.dataset[dataKey];
      }
    }
  }

  function applyFitState(root, spacing, lh, scale) {
    setAttrOrRemove(root, "data-fit-spacing", "fitSpacing", spacing === "tight" ? "tight" : null);
    setAttrOrRemove(root, "data-fit-lh", "fitLh", lh === "tight" ? "tight" : null);
    if (scale < 0.999) {
      var s = Math.round(scale * 1000) / 1000;
      setAttrOrRemove(root, "data-fit-scale", "fitScale", String(s));
      if (root.style && typeof root.style.setProperty === "function") {
        root.style.setProperty("--resume-fit-scale", String(s));
        root.style.setProperty("--resume-fit-width", "100%");
      }
    } else {
      setAttrOrRemove(root, "data-fit-scale", "fitScale", null);
      if (root.style && typeof root.style.removeProperty === "function") {
        root.style.removeProperty("--resume-fit-scale");
        root.style.removeProperty("--resume-fit-width");
      }
    }
    void root.offsetHeight;
  }

  function measureOnePageRoot(root) {
    var rootStyle = window.getComputedStyle(root);
    var padTop = parseFloat(rootStyle.paddingTop) || 0;
    var padBottom = parseFloat(rootStyle.paddingBottom) || 0;
    var borderTop = parseFloat(rootStyle.borderTopWidth) || 0;
    var borderBottom = parseFloat(rootStyle.borderBottomWidth) || 0;
    var available = Math.max(1, mmToPx(297) - padTop - padBottom - borderTop - borderBottom);
    var rootRect = root.getBoundingClientRect();
    var contentTop = rootRect.top + borderTop + padTop;

    var all = root.querySelectorAll ? root.querySelectorAll("*") : [];
    var lastBottom = contentTop;
    for (var i = 0; i < all.length; i += 1) {
      var el = all[i];
      if (!isVisibleContentElement(el)) continue;
      var b = el.getBoundingClientRect().bottom;
      if (b > lastBottom) lastBottom = b;
    }

    var used = Math.max(0, lastBottom - contentTop);
    return {
      available: available,
      used: used,
      overflow: used - (available - 2),
    };
  }

  function fitAndMeasureOnePage(root, forceRecompute) {
    var ds = root.dataset || {};
    var userSpacing = ds.userFitSpacing || "normal";
    var userLh = ds.userFitLh || "normal";
    var userScale = parseFloat(ds.userFitScale || "1") || 1;
    var fontStatus = document.fonts && document.fonts.status ? document.fonts.status : "ready";
    var htmlLen = typeof root.innerHTML === "string" ? root.innerHTML.length : 0;
    var rootW = Math.round(root.getBoundingClientRect().width);
    var fitKey = [htmlLen, rootW, userSpacing, userLh, userScale, fontStatus].join(":");

    if (!forceRecompute && fitKey === lastOnePageKey && lastOnePageMetric) {
      return [lastOnePageMetric];
    }

    if (root.classList && typeof root.classList.add === "function") {
      root.classList.add("wb-measuring");
    }

    var appliedScale = userScale;
    var autoFitted = false;
    var finalM;

    try {
      applyFitState(root, userSpacing, userLh, userScale);
      finalM = measureOnePageRoot(root);

      if (finalM.overflow > 0 && userSpacing !== "tight") {
        autoFitted = true;
        applyFitState(root, "tight", userLh, userScale);
        finalM = measureOnePageRoot(root);
      }

      if (finalM.overflow > 0 && userLh !== "tight") {
        autoFitted = true;
        applyFitState(root, "tight", "tight", userScale);
        finalM = measureOnePageRoot(root);
      }

      if (finalM.overflow > 0) {
        autoFitted = true;
        var minScale = Math.min(MIN_ONE_PAGE_SCALE, userScale);
        var low = minScale;
        var high = userScale;
        var best = minScale;
        var targetMax = finalM.available * 0.96;

        for (var iter = 0; iter < 12; iter += 1) {
          var mid = (low + high) / 2;
          applyFitState(root, "tight", "tight", mid);
          var probe = measureOnePageRoot(root);
          if (probe.used <= targetMax) {
            best = mid;
            low = mid;
          } else {
            high = mid;
          }
        }

        appliedScale = Math.max(minScale, Math.floor(best * 100) / 100);
        applyFitState(root, "tight", "tight", appliedScale);
        finalM = measureOnePageRoot(root);
      }
    } finally {
      if (root.classList && typeof root.classList.remove === "function") {
        root.classList.remove("wb-measuring");
      }
    }

    var fill = finalM.available > 0 ? Math.round((finalM.used / finalM.available) * 100) : 0;
    var overflowPx = Math.max(0, Math.round(finalM.used - finalM.available));
    lastOnePageKey = fitKey;
    lastOnePageMetric = {
      page: 1,
      fill: fill,
      overflowPx: overflowPx,
      appliedScale: Math.round(appliedScale * 100) / 100,
      autoFitted: autoFitted,
    };
    return [lastOnePageMetric];
  }

  function measureAsuSheets(sheets) {
    if (sheets.length === 1 && isStrictOnePageElement(sheets[0])) {
      return fitAndMeasureOnePage(sheets[0], false);
    }
    var printableHeight = mmToPx(282);
    var isContinuous =
      (document.body.dataset && document.body.dataset.pageMode === "continuous") ||
      document.body.getAttribute("data-page-mode") === "continuous";
    var pages = [];
    for (var i = 0; i < sheets.length; i += 1) {
      var sheet = sheets[i];
      var root = (sheet.querySelector && sheet.querySelector(':scope > [contenteditable="true"]')) || sheet;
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
    if (isStrictOnePageElement(pageEl)) {
      return fitAndMeasureOnePage(pageEl, false);
    }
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

  function collectTextNodes(el, out) {
    if (!el || !el.childNodes) return;
    for (var i = 0; i < el.childNodes.length; i += 1) {
      var n = el.childNodes[i];
      if (n.nodeType === 3) {
        if (n.textContent && n.textContent.length > 0) out.push(n);
      } else if (n.nodeType === 1) {
        collectTextNodes(n, out);
      }
    }
  }

  function groupLineRects(rects) {
    var lines = [];
    for (var i = 0; i < rects.length; i += 1) {
      var r = rects[i];
      if (!r || r.width <= 0.5 || r.height <= 0.5) continue;
      var cy = r.top + r.height / 2;
      var matched = null;
      for (var j = 0; j < lines.length; j += 1) {
        if (Math.abs(lines[j].cy - cy) <= Math.max(4, r.height * 0.45)) {
          matched = lines[j];
          break;
        }
      }
      if (matched) {
        matched.left = Math.min(matched.left, r.left);
        matched.right = Math.max(matched.right, r.right);
        matched.top = Math.min(matched.top, r.top);
        matched.bottom = Math.max(matched.bottom, r.bottom);
        matched.cy = (matched.top + matched.bottom) / 2;
      } else {
        lines.push({
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          cy: cy,
        });
      }
    }
    lines.sort(function (a, b) { return a.top - b.top; });
    return lines;
  }

  function extractLastLineTail(el, lastLineTop, fallbackText) {
    try {
      var textNodes = [];
      collectTextNodes(el, textNodes);
      if (textNodes.length === 0) return fallbackText.slice(-16);
      var range = document.createRange();
      var tailChars = "";
      for (var i = textNodes.length - 1; i >= 0; i -= 1) {
        var tn = textNodes[i];
        var txt = tn.textContent || "";
        for (var k = txt.length - 1; k >= 0; k -= 1) {
          range.setStart(tn, k);
          range.setEnd(tn, k + 1);
          var cr = range.getClientRects();
          if (!cr || cr.length === 0) continue;
          var rect = cr[0];
          if (rect.top >= lastLineTop - 4) {
            tailChars = txt[k] + tailChars;
          } else {
            return tailChars.trim() || fallbackText.slice(-12);
          }
        }
      }
      return tailChars.trim() || fallbackText.slice(-12);
    } catch (_e) {
      return fallbackText.slice(-12);
    }
  }

  function measureWrapIssues() {
    if (typeof document.createRange !== "function") return null;
    var candidates = document.querySelectorAll(
      "li[data-node-id], p.section-copy[data-node-id], section.section > div > span[data-node-id]"
    );
    var issues = [];
    for (var i = 0; i < candidates.length; i += 1) {
      var el = candidates[i];
      if (el.classList && el.classList.contains("sub-project-item")) {
        el.removeAttribute("data-wrap-warning");
        el.removeAttribute("data-wrap-pct");
        continue;
      }
      var style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      var range = document.createRange();
      range.selectNodeContents(el);
      var rects = range.getClientRects();
      if (!rects || rects.length === 0) {
        el.removeAttribute("data-wrap-warning");
        el.removeAttribute("data-wrap-pct");
        continue;
      }
      var lines = groupLineRects(rects);
      if (lines.length < 2) {
        el.removeAttribute("data-wrap-warning");
        el.removeAttribute("data-wrap-pct");
        continue;
      }
      var elRect = el.getBoundingClientRect();
      var padRight = parseFloat(style.paddingRight) || 0;
      var availRight = elRect.right - padRight;
      var availWidth = Math.max(1, availRight - lines[0].left);
      var lastLine = lines[lines.length - 1];
      var lastWidth = Math.max(0, lastLine.right - lastLine.left);
      var pct = Math.round((lastWidth / availWidth) * 100);
      if (pct < 50) {
        var rawText = (el.innerText || el.textContent || "").trim();
        var tailText = extractLastLineTail(el, lastLine.top, rawText);
        if (tailText.length > 26) {
          tailText = "…" + tailText.slice(-25);
        }
        el.setAttribute("data-wrap-warning", "true");
        el.setAttribute("data-wrap-pct", String(pct));
        issues.push({
          nodeId: el.getAttribute("data-node-id"),
          lineCount: lines.length,
          lastLinePct: pct,
          tailText: tailText,
        });
      } else {
        el.removeAttribute("data-wrap-warning");
        el.removeAttribute("data-wrap-pct");
      }
    }
    return issues;
  }

  function postQaMetrics(forceRecompute) {
    if (forceRecompute) {
      lastOnePageKey = "";
    }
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
    var wrapIssues = measureWrapIssues();
    var msg = { source: SOURCE_PREVIEW, type: "qa-metrics", pages: pages };
    if (wrapIssues !== null) {
      msg.wrapIssues = wrapIssues;
    }
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(msg, "*");
    }
  }

  function scheduleQaMetrics(forceRecompute) {
    if (forceRecompute === true) {
      lastOnePageKey = "";
    }
    if (qaRaf !== null) {
      window.cancelAnimationFrame(qaRaf);
    }
    qaRaf = window.requestAnimationFrame(function () {
      qaRaf = null;
      postQaMetrics(false);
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
      scheduleQaMetrics(true);
    }
  }

  document.addEventListener("click", handleClick, true);
  window.addEventListener("message", handleMessage);
  window.addEventListener("load", function () {
    scheduleQaMetrics(true);
  });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(function () {
        scheduleQaMetrics(true);
      })
      .catch(function () {});
  }

  if (typeof window.ResizeObserver === "function") {
    var observer = new window.ResizeObserver(function () {
      scheduleQaMetrics(false);
    });
    if (document.body) {
      observer.observe(document.body);
    }
    var mainEl = document.querySelector("main");
    if (mainEl) {
      observer.observe(mainEl);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      scheduleQaMetrics(true);
    });
  } else {
    scheduleQaMetrics(true);
  }
})();

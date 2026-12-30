(function (root) {
  var POPOUT_WIDTH = 420;
  var POPOUT_HEIGHT = 640;
  var POPOUT_FLAG = "popout";
  var POPUP_NAME = "claude-chat-popout";
  var DESKTOP_POINTER_QUERY = "(hover: hover) and (pointer: fine)";

  function isFramedWindow(win) {
    try {
      return win.self !== win.top;
    } catch (err) {
      return true;
    }
  }

  function hasDocumentPiP(win) {
    return Boolean(
      win &&
        win.documentPictureInPicture &&
        typeof win.documentPictureInPicture.requestWindow === "function",
    );
  }

  function isDesktopPointer(win) {
    if (!win || typeof win.matchMedia !== "function") {
      return true;
    }
    var coarse = win.matchMedia("(pointer: coarse)").matches;
    var noHover = win.matchMedia("(hover: none)").matches;
    var touchPoints = (win.navigator && win.navigator.maxTouchPoints) || 0;
    if (coarse) {
      return false;
    }
    if (noHover && touchPoints > 0) {
      return false;
    }
    return true;
  }

  function searchParams(search) {
    var raw = String(search || "");
    if (raw.charAt(0) === "?") {
      raw = raw.slice(1);
    }
    return new URLSearchParams(raw);
  }

  function hasPopoutFlag(search) {
    return searchParams(search).get(POPOUT_FLAG) === "1";
  }

  function withPopoutFlag(href) {
    var url = new URL(href, "http://localhost/");
    url.searchParams.set(POPOUT_FLAG, "1");
    return url.toString();
  }

  function withoutPopoutFlag(href) {
    var url = new URL(href, "http://localhost/");
    url.searchParams.delete(POPOUT_FLAG);
    return url.toString();
  }

  function choosePopoutMode(input) {
    var framed = Boolean(input && input.framed);
    var pipAvailable = Boolean(input && input.hasDocumentPiP);
    var errorName = input && input.errorName ? String(input.errorName) : "";

    if (framed) {
      return "open-top-level";
    }
    if (!pipAvailable || errorName === "NotSupportedError" || errorName === "NotAllowedError") {
      return "compact-popup";
    }
    return "document-pip";
  }

  function shouldShowPopoutButton(input) {
    return Boolean(input && input.desktopPointer);
  }

  function popupFeatures() {
    return "popup,width=" + POPOUT_WIDTH + ",height=" + POPOUT_HEIGHT;
  }

  function copyCssVars(fromDoc, toDoc) {
    var fromWin = fromDoc.defaultView;
    if (!fromWin) {
      return;
    }
    var computed = fromWin.getComputedStyle(fromDoc.documentElement);
    for (var i = 0; i < computed.length; i += 1) {
      var prop = computed[i];
      if (prop && prop.indexOf("--") === 0) {
        toDoc.documentElement.style.setProperty(prop, computed.getPropertyValue(prop));
      }
    }
    if (fromDoc.documentElement.style.cssText) {
      toDoc.documentElement.style.cssText += ";" + fromDoc.documentElement.style.cssText;
    }
    toDoc.documentElement.style.colorScheme = computed.colorScheme || "";
    if (fromDoc.documentElement.className) {
      toDoc.documentElement.className = fromDoc.documentElement.className;
    }
  }

  function copyStylesheets(fromDoc, toDoc) {
    var pending = [];
    var nodes = fromDoc.querySelectorAll('link[rel="stylesheet"], style');
    Array.prototype.forEach.call(nodes, function (node) {
      if (node.tagName === "STYLE") {
        var style = toDoc.createElement("style");
        style.textContent = node.textContent;
        toDoc.head.appendChild(style);
        return;
      }
      var href = node.href || node.getAttribute("href");
      if (!href) {
        return;
      }
      var link = toDoc.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      if (node.media) {
        link.media = node.media;
      }
      pending.push(
        new Promise(function (resolve) {
          link.addEventListener("load", resolve);
          link.addEventListener("error", resolve);
        }),
      );
      toDoc.head.appendChild(link);
    });

    Array.prototype.forEach.call(fromDoc.styleSheets, function (sheet) {
      try {
        if (!sheet.cssRules || sheet.href) {
          return;
        }
        var css = Array.prototype.map
          .call(sheet.cssRules, function (rule) {
            return rule.cssText;
          })
          .join("\n");
        var inline = toDoc.createElement("style");
        inline.textContent = css;
        toDoc.head.appendChild(inline);
      } catch (err) {
        // Cross-origin sheets are copied via the original link href.
      }
    });

    return Promise.all(pending);
  }

  function prepareTargetDocument(fromDoc, toDoc) {
    toDoc.documentElement.lang = fromDoc.documentElement.lang || "en";
    toDoc.head.innerHTML = "";
    toDoc.title = fromDoc.title || "Claude Chat";
    var charset = toDoc.createElement("meta");
    charset.setAttribute("charset", "utf-8");
    toDoc.head.appendChild(charset);
    var viewport = toDoc.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover";
    toDoc.head.appendChild(viewport);
    var base = fromDoc.querySelector("base");
    if (base && base.href) {
      var baseEl = toDoc.createElement("base");
      baseEl.href = base.href;
      toDoc.head.appendChild(baseEl);
    }
    toDoc.body.style.margin = "0";
    toDoc.body.style.height = "100%";
    toDoc.documentElement.style.height = "100%";
    toDoc.documentElement.classList.add("in-popout");
    copyCssVars(fromDoc, toDoc);
    return copyStylesheets(fromDoc, toDoc);
  }

  function mount(options) {
    var win = (options && options.window) || root;
    var doc = win.document;
    var button = doc.getElementById("popoutBtn");
    var prompt = doc.getElementById("popoutPrompt");
    var promptOpenBtn = doc.getElementById("openFloatingBtn");
    var promptDismissBtn = doc.getElementById("dismissPopoutPrompt");
    var placeholder = doc.getElementById("popoutPlaceholder");
    var bringBackBtn = doc.getElementById("bringBackBtn");
    var app = doc.getElementById("app");
    var authModal = doc.getElementById("authModal");
    if (!button || !app) {
      return null;
    }

    var home = {
      appParent: app.parentNode,
      appNext: app.nextSibling,
      modalParent: authModal ? authModal.parentNode : null,
      modalNext: authModal ? authModal.nextSibling : null,
    };
    var pipWindow = null;
    var moving = false;

    function syncButtonVisibility() {
      var show = shouldShowPopoutButton({ desktopPointer: isDesktopPointer(win) });
      button.classList.toggle("hidden", !show);
      button.hidden = !show;
    }

    function showPlaceholder(show) {
      if (!placeholder) {
        return;
      }
      placeholder.classList.toggle("hidden", !show);
    }

    function hidePrompt() {
      if (prompt) {
        prompt.classList.add("hidden");
      }
    }

    function showPrompt() {
      if (!prompt || isFramedWindow(win) || !hasPopoutFlag(win.location.search)) {
        return;
      }
      prompt.classList.remove("hidden");
      if (promptOpenBtn) {
        promptOpenBtn.focus();
      }
    }

    function restoreApp() {
      if (home.appParent && app.parentNode !== home.appParent) {
        home.appParent.insertBefore(app, home.appNext);
      }
      if (authModal && home.modalParent && authModal.parentNode !== home.modalParent) {
        home.modalParent.insertBefore(authModal, home.modalNext);
      }
      doc.documentElement.classList.remove("popout-open");
      showPlaceholder(false);
      pipWindow = null;
    }

    function moveAppTo(targetWin) {
      targetWin.document.body.appendChild(app);
      if (authModal) {
        targetWin.document.body.appendChild(authModal);
      }
      targetWin.document.documentElement.classList.add("in-popout");
      doc.documentElement.classList.add("popout-open");
      showPlaceholder(true);
    }

    function adoptIntoWindow(targetWin) {
      if (!targetWin || targetWin.closed) {
        return Promise.reject(new Error("Pop-out window is not available"));
      }
      return prepareTargetDocument(doc, targetWin.document).then(function () {
        moveAppTo(targetWin);
        pipWindow = targetWin;
        targetWin.addEventListener("pagehide", function () {
          restoreApp();
        });
        return targetWin;
      });
    }

    function closePip() {
      if (pipWindow && !pipWindow.closed) {
        pipWindow.close();
        return;
      }
      restoreApp();
    }

    function openTopLevel() {
      var url = withPopoutFlag(win.location.href);
      var opened = win.open(url, "_blank");
      if (opened) {
        return opened;
      }
      try {
        if (win.top && win.top !== win) {
          win.top.location.href = url;
          return win.top;
        }
      } catch (err) {
        // Cross-origin parents cannot be navigated from here.
      }
      win.location.href = url;
      return win;
    }

    function openCompactPopup() {
      var url = withoutPopoutFlag(win.location.href);
      return win.open(url, POPUP_NAME, popupFeatures());
    }

    function openDocumentPip() {
      return win.documentPictureInPicture
        .requestWindow({ width: POPOUT_WIDTH, height: POPOUT_HEIGHT })
        .then(function (nextPip) {
          return adoptIntoWindow(nextPip);
        });
    }

    function runPopout() {
      if (moving) {
        return Promise.resolve(null);
      }
      if (pipWindow && !pipWindow.closed) {
        pipWindow.focus();
        return Promise.resolve(pipWindow);
      }

      var framed = isFramedWindow(win);
      var pipAvailable = hasDocumentPiP(win);
      var mode = choosePopoutMode({ framed: framed, hasDocumentPiP: pipAvailable });

      if (mode === "open-top-level") {
        return Promise.resolve(openTopLevel());
      }
      if (mode === "compact-popup") {
        hidePrompt();
        return Promise.resolve(openCompactPopup());
      }

      moving = true;
      return openDocumentPip()
        .then(function (opened) {
          hidePrompt();
          return opened;
        })
        .catch(function (err) {
          var fallback = choosePopoutMode({
            framed: false,
            hasDocumentPiP: pipAvailable,
            errorName: err && err.name,
          });
          if (fallback === "compact-popup") {
            hidePrompt();
            return openCompactPopup();
          }
          throw err;
        })
        .then(function (result) {
          moving = false;
          return result;
        }, function (err) {
          moving = false;
          throw err;
        });
    }

    syncButtonVisibility();
    if (typeof win.matchMedia === "function") {
      ["(pointer: coarse)", "(hover: none)", DESKTOP_POINTER_QUERY].forEach(function (query) {
        var item = win.matchMedia(query);
        if (typeof item.addEventListener === "function") {
          item.addEventListener("change", syncButtonVisibility);
        } else if (typeof item.addListener === "function") {
          item.addListener(syncButtonVisibility);
        }
      });
    }

    button.addEventListener("click", function () {
      runPopout();
    });
    if (promptOpenBtn) {
      promptOpenBtn.addEventListener("click", function () {
        runPopout();
      });
    }
    if (promptDismissBtn) {
      promptDismissBtn.addEventListener("click", hidePrompt);
    }
    if (bringBackBtn) {
      bringBackBtn.addEventListener("click", closePip);
    }

    showPrompt();

    return {
      runPopout: runPopout,
      adoptIntoWindow: adoptIntoWindow,
      restoreApp: restoreApp,
      closePip: closePip,
      getPipWindow: function () {
        return pipWindow;
      },
    };
  }

  var api = {
    POPOUT_WIDTH: POPOUT_WIDTH,
    POPOUT_HEIGHT: POPOUT_HEIGHT,
    POPUP_NAME: POPUP_NAME,
    DESKTOP_POINTER_QUERY: DESKTOP_POINTER_QUERY,
    isFramedWindow: isFramedWindow,
    hasDocumentPiP: hasDocumentPiP,
    isDesktopPointer: isDesktopPointer,
    hasPopoutFlag: hasPopoutFlag,
    withPopoutFlag: withPopoutFlag,
    withoutPopoutFlag: withoutPopoutFlag,
    choosePopoutMode: choosePopoutMode,
    shouldShowPopoutButton: shouldShowPopoutButton,
    popupFeatures: popupFeatures,
    copyStylesheets: copyStylesheets,
    prepareTargetDocument: prepareTargetDocument,
    mount: mount,
  };

  root.ClaudeChatPopout = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  if (root.document && root.document.getElementById("popoutBtn")) {
    var start = function () {
      api.active = mount({ window: root });
    };
    if (root.document.readyState === "loading") {
      root.document.addEventListener("DOMContentLoaded", start);
    } else {
      start();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);

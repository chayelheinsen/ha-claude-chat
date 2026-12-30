import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInNewContext } from "node:vm";

type PopoutApi = {
  choosePopoutMode: (input: {
    framed: boolean;
    hasDocumentPiP: boolean;
    errorName?: string | null;
  }) => "open-top-level" | "document-pip" | "compact-popup";
  shouldShowPopoutButton: (input: { desktopPointer: boolean }) => boolean;
  hasPopoutFlag: (search: string) => boolean;
  withPopoutFlag: (href: string) => string;
  withoutPopoutFlag: (href: string) => string;
  popupFeatures: () => string;
  isFramedWindow: (win: { self: unknown; top: unknown }) => boolean;
  hasDocumentPiP: (win: { documentPictureInPicture?: { requestWindow?: unknown } }) => boolean;
  isDesktopPointer: (win: {
    matchMedia: (query: string) => { matches: boolean };
    navigator?: { maxTouchPoints?: number };
  }) => boolean;
};

function loadPopout(): PopoutApi {
  const source = readFileSync(new URL("../public/popout.js", import.meta.url), "utf8");
  const context = { URL, URLSearchParams, module: { exports: {} as PopoutApi } };
  runInNewContext(source, createContext(context));
  const api = (context as { ClaudeChatPopout?: PopoutApi; module: { exports: PopoutApi } }).ClaudeChatPopout
    ?? context.module.exports;
  if (!api?.choosePopoutMode) {
    throw new Error("ClaudeChatPopout was not registered");
  }
  return api;
}

describe("pop-out decision logic", () => {
  const popout = loadPopout();

  it("opens a top-level window when the chat is inside an iframe", () => {
    assert.equal(
      popout.choosePopoutMode({ framed: true, hasDocumentPiP: true }),
      "open-top-level",
    );
    assert.equal(
      popout.choosePopoutMode({ framed: true, hasDocumentPiP: false }),
      "open-top-level",
    );
    assert.equal(
      popout.choosePopoutMode({
        framed: true,
        hasDocumentPiP: true,
        errorName: "NotAllowedError",
      }),
      "open-top-level",
    );
  });

  it("uses Document Picture-in-Picture on a top-level window when the API exists", () => {
    assert.equal(
      popout.choosePopoutMode({ framed: false, hasDocumentPiP: true }),
      "document-pip",
    );
  });

  it("falls back to a compact popup when the API is missing or unsupported", () => {
    assert.equal(
      popout.choosePopoutMode({ framed: false, hasDocumentPiP: false }),
      "compact-popup",
    );
    assert.equal(
      popout.choosePopoutMode({
        framed: false,
        hasDocumentPiP: true,
        errorName: "NotSupportedError",
      }),
      "compact-popup",
    );
    assert.equal(
      popout.choosePopoutMode({
        framed: false,
        hasDocumentPiP: true,
        errorName: "NotAllowedError",
      }),
      "compact-popup",
    );
  });

  it("shows the header button only for a desktop pointer", () => {
    assert.equal(popout.shouldShowPopoutButton({ desktopPointer: true }), true);
    assert.equal(popout.shouldShowPopoutButton({ desktopPointer: false }), false);
    assert.equal(
      popout.isDesktopPointer({
        matchMedia(query: string) {
          return { matches: query === "(pointer: coarse)" || query === "(hover: none)" };
        },
        navigator: { maxTouchPoints: 5 },
      }),
      false,
    );
    assert.equal(
      popout.isDesktopPointer({
        matchMedia() {
          return { matches: false };
        },
        navigator: { maxTouchPoints: 0 },
      }),
      true,
    );
  });

  it("detects framed windows and the Document PiP API without user-agent sniffing", () => {
    const top = {};
    assert.equal(popout.isFramedWindow({ self: top, top }), false);
    assert.equal(popout.isFramedWindow({ self: {}, top }), true);
    assert.equal(popout.hasDocumentPiP({}), false);
    assert.equal(
      popout.hasDocumentPiP({ documentPictureInPicture: { requestWindow() {} } }),
      true,
    );
  });

  it("adds and removes the popout query flag used by the iframe handoff", () => {
    const ingress = "https://ha.example/api/hassio_ingress/token123/";
    assert.equal(popout.hasPopoutFlag(""), false);
    assert.equal(popout.hasPopoutFlag("?popout=1"), true);
    assert.equal(popout.hasPopoutFlag("popout=1&x=2"), true);
    const flagged = popout.withPopoutFlag(ingress);
    assert.equal(flagged, "https://ha.example/api/hassio_ingress/token123/?popout=1");
    assert.equal(popout.withoutPopoutFlag(flagged), ingress);
    assert.match(popout.popupFeatures(), /popup/);
    assert.match(popout.popupFeatures(), /width=420/);
    assert.match(popout.popupFeatures(), /height=640/);
  });
});

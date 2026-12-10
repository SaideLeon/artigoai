import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  STORAGE_SCREEN_MAXIMIZED,
  getNativeFullscreenElement,
  isNativeFullscreenSupported,
} from "@/components/FullscreenProvider";

describe("Maximização de tela — Fullscreen API e expansão total do layout", () => {
  test("helpers de fullscreen detectam corretamente suporte padrão e webkit", () => {
    assert.equal(STORAGE_SCREEN_MAXIMIZED, "mulebi:screen-maximized:v1");
    assert.equal(getNativeFullscreenElement(null), null);
    assert.equal(isNativeFullscreenSupported(null), false);

    const mockEl = { tagName: "HTML" } as unknown as Element;
    const mockDoc = {
      fullscreenElement: null,
      webkitFullscreenElement: mockEl,
      fullscreenEnabled: true,
      documentElement: {
        requestFullscreen: async () => undefined,
      },
    } as unknown as Document;

    assert.equal(getNativeFullscreenElement(mockDoc), mockEl);
    assert.equal(isNativeFullscreenSupported(mockDoc), true);

    const disabledDoc = {
      fullscreenEnabled: false,
      documentElement: {
        requestFullscreen: async () => undefined,
      },
    } as unknown as Document;
    assert.equal(isNativeFullscreenSupported(disabledDoc), false);
  });

  test("layout global e globals.css aplicam FullscreenProvider e regra .screen-maximized .maximize-container", () => {
    const layoutSrc = readFileSync(
      path.join(process.cwd(), "app", "layout.tsx"),
      "utf8"
    );
    const cssSrc = readFileSync(
      path.join(process.cwd(), "app", "globals.css"),
      "utf8"
    );
    const providerSrc = readFileSync(
      path.join(process.cwd(), "components", "FullscreenProvider.tsx"),
      "utf8"
    );
    const buttonSrc = readFileSync(
      path.join(process.cwd(), "components", "FullscreenToggleButton.tsx"),
      "utf8"
    );

    assert.ok(layoutSrc.includes("<FullscreenProvider>"));
    assert.ok(cssSrc.includes("html.screen-maximized .maximize-container"));
    assert.ok(cssSrc.includes("max-width: none !important"));
    assert.ok(providerSrc.includes("requestFullscreen"));
    assert.ok(providerSrc.includes("exitFullscreen"));
    assert.ok(providerSrc.includes("fullscreenchange"));
    assert.ok(buttonSrc.includes("Maximize2"));
    assert.ok(buttonSrc.includes("Minimize2"));
    assert.ok(buttonSrc.includes("aria-pressed={isMaximized}"));
  });

  test("todas as áreas do site incluem botão de maximizar tela e expansão de largura", () => {
    const filesWithToggle = [
      "components/TopBar.tsx",
      "components/LandingPage.tsx",
      "components/AdminDashboard.tsx",
      "components/PartnerDashboardClient.tsx",
      "components/LegalPageLayout.tsx",
      "components/mascot/RobotDemo.tsx",
    ];

    for (const rel of filesWithToggle) {
      const src = readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.ok(
        src.includes("FullscreenToggleButton"),
        `${rel} deve incluir FullscreenToggleButton`
      );
    }

    const filesWithMaximizeContainer = [
      "components/ArticleStudioApp.tsx",
      "components/ArticleWorkspace.tsx",
      "components/LibraryViews.tsx",
      "components/LandingPage.tsx",
      "components/AdminDashboard.tsx",
      "components/PartnerDashboardClient.tsx",
      "components/LegalPageLayout.tsx",
      "components/mascot/RobotDemo.tsx",
    ];

    for (const rel of filesWithMaximizeContainer) {
      const src = readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.ok(
        src.includes("maximize-container"),
        `${rel} deve marcar containers principais com maximize-container`
      );
    }

    const sidebarSrc = readFileSync(
      path.join(process.cwd(), "components", "Sidebar.tsx"),
      "utf8"
    );
    const topBarSrc = readFileSync(
      path.join(process.cwd(), "components", "TopBar.tsx"),
      "utf8"
    );
    const studioSrc = readFileSync(
      path.join(process.cwd(), "components", "ArticleStudioApp.tsx"),
      "utf8"
    );
    assert.ok(!sidebarSrc.includes("lg:block"));
    assert.ok(sidebarSrc.includes("fixed inset-0 z-50 flex"));
    assert.ok(topBarSrc.includes('aria-label="Abrir menu lateral"'));
    assert.ok(!topBarSrc.includes("lg:hidden"));
    assert.ok(studioSrc.includes("maximize-container"));
    assert.ok(!studioSrc.includes("max-w-[1360px]"));
  });
});

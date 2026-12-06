import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

describe("AdminDashboard — Hub Unificado de Administração", () => {
  test("organiza navegação entre Prospecção, Roteiros YouTube, E-mails e Parceiros", () => {
    const src = readFileSync(
      path.join(process.cwd(), "components/AdminDashboard.tsx"),
      "utf8"
    );

    assert.ok(src.includes('"Prospecção"'));
    assert.ok(src.includes('"Roteiros YouTube"'));
    assert.ok(src.includes('"E-mails"'));
    assert.ok(src.includes('"Parceiros"'));
    assert.ok(src.includes('"Usuários & Acesso"'));
    assert.ok(src.includes('"Estilos Visuais"'));

    assert.ok(src.includes("/api/admin/session"));
    assert.ok(src.includes("<AdminProspectingWorkspace"));
    assert.ok(src.includes("<AdminScriptsWorkspace"));
    assert.ok(src.includes("<AdminEmailInbox"));
    assert.ok(src.includes("<AdminPartnersClient embeddedInHub"));
    assert.ok(src.includes("<AdminUsersAccessWorkspace"));
    assert.ok(src.includes("<AdminStyleShowcaseWorkspace"));
  });

  test("rotas /admin e subrotas montam AdminDashboard com a seção inicial correta", () => {
    const hub = readFileSync(
      path.join(process.cwd(), "app/admin/page.tsx"),
      "utf8"
    );
    const prospeccao = readFileSync(
      path.join(process.cwd(), "app/admin/prospeccao/page.tsx"),
      "utf8"
    );
    const roteiros = readFileSync(
      path.join(process.cwd(), "app/admin/roteiros/page.tsx"),
      "utf8"
    );
    const emails = readFileSync(
      path.join(process.cwd(), "app/admin/emails/page.tsx"),
      "utf8"
    );
    const parceiros = readFileSync(
      path.join(process.cwd(), "app/admin/parceiros/page.tsx"),
      "utf8"
    );
    const usuarios = readFileSync(
      path.join(process.cwd(), "app/admin/usuarios/page.tsx"),
      "utf8"
    );
    const estilos = readFileSync(
      path.join(process.cwd(), "app/admin/estilos/page.tsx"),
      "utf8"
    );

    assert.ok(hub.includes('<AdminDashboard initialSection="prospeccao" />'));
    assert.ok(
      prospeccao.includes('<AdminDashboard initialSection="prospeccao" />')
    );
    assert.ok(
      roteiros.includes('<AdminDashboard initialSection="roteiros" />')
    );
    assert.ok(emails.includes('<AdminDashboard initialSection="emails" />'));
    assert.ok(
      parceiros.includes('<AdminDashboard initialSection="parceiros" />')
    );
    assert.ok(
      usuarios.includes('<AdminDashboard initialSection="usuarios" />')
    );
    assert.ok(
      estilos.includes('<AdminDashboard initialSection="estilos" />')
    );
  });

  test("Sidebar aponta para /admin e AdminPartnersClient suporta modo embeddedInHub", () => {
    const sidebar = readFileSync(
      path.join(process.cwd(), "components/Sidebar.tsx"),
      "utf8"
    );
    const partners = readFileSync(
      path.join(process.cwd(), "components/AdminPartnersClient.tsx"),
      "utf8"
    );

    assert.ok(sidebar.includes('href="/admin"'));
    assert.ok(sidebar.includes('href="/admin/usuarios"'));
    assert.ok(sidebar.includes('href="/admin/estilos"'));
    assert.ok(partners.includes("embeddedInHub = false"));
    assert.ok(partners.includes("!embeddedInHub"));
  });
});

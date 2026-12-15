import { ImageResponse } from "next/og";

export const alt = "Ohona — Estúdio de Criação de Vídeos com IA";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", flexDirection: "column",
        justifyContent: "space-between", padding: "64px 72px",
        background: "linear-gradient(135deg, #0B1124 0%, #151F42 52%, #4338CA 100%)",
        color: "#F8FAFC", fontFamily: "sans-serif",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div style={{
            width: "64px", height: "64px", borderRadius: "18px",
            background: "linear-gradient(135deg, #5B4AF4 0%, #2563EB 100%)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: "34px", fontWeight: 800, color: "#FFFFFF",
          }}>O</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: "32px", fontWeight: 800, color: "#FFFFFF" }}>Ohona</span>
            <span style={{ fontSize: "17px", color: "#C4B5FD" }}>Estúdio de criação audiovisual</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "1000px" }}>
          <div style={{ fontSize: "64px", fontWeight: 800, lineHeight: 1.08, letterSpacing: "-0.03em" }}>
            A tua próxima ideia merece ser um vídeo.
          </div>
          <div style={{ fontSize: "27px", lineHeight: 1.4, color: "#CBD5E1" }}>
            Transforma narrações em projetos visuais com cenas, imagens, legendas e edição assistida por IA.
          </div>
        </div>
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          borderTop: "1px solid rgba(148, 163, 184, 0.25)", paddingTop: "24px",
          fontSize: "20px", color: "#E2E8F0",
        }}>
          <span>Planeamento visual por IA</span><span>·</span><span>Legendas sincronizadas</span>
          <span>·</span><span>Editor audiovisual</span>
        </div>
      </div>
    ),
    { ...size }
  );
}

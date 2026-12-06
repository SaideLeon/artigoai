export type ParsedApiJsonResult<T extends Record<string, unknown>> = {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage: string;
  code?: string;
  isNonJson: boolean;
};

export function mapHttpStatusToPortugueseMessage(status: number): string {
  if (status === 504) {
    return "O servidor demorou além do tempo limite (504). Tente novamente.";
  }
  if (status === 502 || status === 503) {
    return `O servidor está temporariamente indisponível (${status}). Tente novamente em instantes.`;
  }
  if (status === 413) {
    return "Os dados enviados excedem o tamanho máximo permitido (413).";
  }
  if (status === 401 || status === 403) {
    return `Sessão expirada ou acesso não autorizado (${status}). Recarregue a página e tente novamente.`;
  }
  if (status >= 500) {
    return `Erro interno no servidor (${status}). Tente novamente em instantes.`;
  }
  if (status >= 400) {
    return `Não foi possível concluir a operação (HTTP ${status}).`;
  }
  return "Resposta inesperada do servidor.";
}

export async function parseApiJsonResponse<
  T extends Record<string, unknown> = Record<string, unknown>,
>(res: Response): Promise<ParsedApiJsonResult<T>> {
  let rawText = "";
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: mapHttpStatusToPortugueseMessage(res.status),
      isNonJson: true,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: ({} as T),
      errorMessage: res.ok ? "" : mapHttpStatusToPortugueseMessage(res.status),
      isNonJson: false,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      const erroText =
        typeof obj.erro === "string" && obj.erro.trim()
          ? obj.erro.trim()
          : typeof obj.error === "string" && obj.error.trim()
          ? obj.error.trim()
          : "";
      const code =
        typeof obj.code === "string" && obj.code.trim()
          ? obj.code.trim()
          : undefined;

      return {
        ok: res.ok,
        status: res.status,
        data: obj as T,
        errorMessage: res.ok
          ? ""
          : erroText || mapHttpStatusToPortugueseMessage(res.status),
        code,
        isNonJson: false,
      };
    }

    return {
      ok: res.ok,
      status: res.status,
      data: null,
      errorMessage: res.ok ? "" : mapHttpStatusToPortugueseMessage(res.status),
      isNonJson: true,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: mapHttpStatusToPortugueseMessage(res.status),
      isNonJson: true,
    };
  }
}

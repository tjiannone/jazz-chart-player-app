import type { Chart } from "@jcp/core";

export interface ReadChartResponse {
  chart: Chart;
  uncertainties: string[];
  unknownSymbols: string[];
}

export async function readChartFromImage(base64: string, mediaType: string): Promise<ReadChartResponse> {
  const res = await fetch("/api/read-chart", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: base64, mediaType }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as ReadChartResponse;
}

import { NextResponse } from "next/server";
import {
  getPublicSupabaseReadClient,
  listStyleShowcaseImages,
} from "@/lib/style-showcase";

export async function GET() {
  try {
    const client = getPublicSupabaseReadClient();
    const { items } = await listStyleShowcaseImages(client);
    return NextResponse.json(
      {
        items: items.map((item) => ({
          styleId: item.styleId,
          imageUrl: item.imageUrl,
          width: item.width,
          height: item.height,
          updatedAt: item.updatedAt,
        })),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { items: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}

import { supabase } from "@/lib/supabase";

export async function GET(
  request: Request,
  {
    params,
  }: {
    params: { id: string };
  }
) {
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", params.id)
    .single();

  if (error) {
    return Response.json(
      { error: error.message },
      { status: 404 }
    );
  }

  return Response.json(data);
}
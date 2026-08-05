import { supabase } from "@/lib/supabase";

export async function GET() {
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .order("event_date", { ascending: true });

  if (error) {
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }

  return Response.json(data);
}

export async function POST(request: Request) {
  const body = await request.json();

  const { data, error } = await supabase
    .from("events")
    .insert([
      {
        title: body.title,
        description: body.description,
        location: body.location,
        category: body.category,
        price: body.price,
        event_date: body.event_date,
        image_url: body.image_url ?? null,
      },
    ])
    .select();

  if (error) {
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }

  return Response.json(data, { status: 201 });
}
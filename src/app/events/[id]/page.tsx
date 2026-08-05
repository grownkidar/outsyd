type Event = {
    id: number;
    title: string;
    description: string;
    location: string;
    category: string;
    price: number;
    event_date: string;
    image_url: string | null;
  };
  
  async function getEvent(id: string): Promise<Event> {
    const res = await fetch(
      `http://localhost:3000/api/events/${id}`,
      {
        cache: "no-store",
      }
    );
  
    if (!res.ok) {
      throw new Error("Event not found");
    }
  
    return res.json();
  }
  
  export default async function EventPage({
    params,
  }: {
    params: { id: string };
  }) {
    const event = await getEvent(params.id);
  
    return (
      <main className="min-h-screen p-8">
  
        <h1 className="text-4xl font-bold">
          {event.title}
        </h1>
  
        <p className="mt-4">
          📍 {event.location}
        </p>
  
        <p>
          🏷️ {event.category}
        </p>
  
        <p>
          💰 ₦{event.price.toLocaleString()}
        </p>
  
        <p>
          📅 {new Date(event.event_date).toLocaleString()}
        </p>
  
        <p className="mt-6">
          {event.description}
        </p>
  
        <button className="mt-8 rounded bg-black px-6 py-3 text-white">
          Buy Ticket
        </button>
  
      </main>
    );
  }
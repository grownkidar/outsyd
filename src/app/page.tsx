import EventCard from "@/components/eventcard";

type Event = {
  id: number;
  title: string;
  description: string;
  location: string;
  category: string;
  price: number;
  event_date: string;
};

async function getEvents(): Promise<Event[]> {
  const res = await fetch("http://localhost:3000/api/events", {
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error("Failed to fetch events");
  }

  return res.json();
}

export default async function Home() {
  const events = await getEvents();
  console.log(events);
  
  return (
    <main className="min-h-screen p-8">
      <h1 className="mb-8 text-4xl font-bold">
        Outsyd
      </h1>

      <div className="grid gap-6">
      {events.map((event) => {
  console.log("EVENT DATA:", event);

  return (
    <EventCard
      key={event.id}
      id={event.id}
      title={event.title}
      location={event.location}
      category={event.category}
      price={event.price}
      eventDate={event.event_date}
    />
  );
})}
         </div>
    </main>
  );
}
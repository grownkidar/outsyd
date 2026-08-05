import Link from "next/link";

type EventCardProps = {
    id: number;
    title: string;
    location: string;
    category: string;
    price: number;
    eventDate: string;
  };
  
  export default function EventCard({
    id,
    title,
    location,
    category,
    price,
    eventDate,
  }: EventCardProps) {
    console.log("CARD ID:", id);
    
    return (
      <div className="border rounded-lg p-4 shadow-sm">
        <h2 className="text-xl font-semibold">{title}</h2>
  
        <p>📍 {location}</p>
  
        <p>🏷️ {category}</p>
  
        <p>💰 ₦{price.toLocaleString()}</p>
  
        <p>📅 {new Date(eventDate).toLocaleString()}</p>
        <div className="mt-4">
  <Link
    href={`/events/${id}`}
    className="rounded bg-black px-4 py-2 text-white"
  >
    View Event
  </Link>
</div>
      </div>
    );
  }
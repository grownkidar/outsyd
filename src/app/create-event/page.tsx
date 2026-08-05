"use client";

import { useState } from "react";

export default function CreateEventPage() {
  const [form, setForm] = useState({
    title: "",
    description: "",
    location: "",
    category: "",
    price: "",
    event_date: "",
  });

  const [message, setMessage] = useState("");

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) {
    setForm({
      ...form,
      [e.target.name]: e.target.value,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    setMessage("Creating event...");

    const response = await fetch("/api/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...form,
        price: Number(form.price),
      }),
    });

    if (response.ok) {
      setMessage("✅ Event created successfully!");

      setForm({
        title: "",
        description: "",
        location: "",
        category: "",
        price: "",
        event_date: "",
      });
    } else {
      const error = await response.json();
      setMessage(`❌ ${error.error}`);
    }
  }

  return (
    <main style={{ padding: 40, maxWidth: 600 }}>
      <h1>Create Event</h1>

      <form onSubmit={handleSubmit}>

        <input
          name="title"
          placeholder="Title"
          value={form.title}
          onChange={handleChange}
        />

        <br /><br />

        <textarea
          name="description"
          placeholder="Description"
          value={form.description}
          onChange={handleChange}
        />

        <br /><br />

        <input
          name="location"
          placeholder="Location"
          value={form.location}
          onChange={handleChange}
        />

        <br /><br />

        <input
          name="category"
          placeholder="Category"
          value={form.category}
          onChange={handleChange}
        />

        <br /><br />

        <input
          type="number"
          name="price"
          placeholder="Price"
          value={form.price}
          onChange={handleChange}
        />

        <br /><br />

        <input
          type="datetime-local"
          name="event_date"
          value={form.event_date}
          onChange={handleChange}
        />

        <br /><br />

        <button type="submit">
          Create Event
        </button>

      </form>

      <p>{message}</p>
    </main>
  );
}
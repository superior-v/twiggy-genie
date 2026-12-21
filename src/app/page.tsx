import Link from "next/link";

const PROMISES = [
  {
    title: "Your allergens are a hard stop",
    body: "A dish containing something on your list cannot enter your cart. The check runs on the server, so no assistant can talk its way past it.",
  },
  {
    title: "Nothing is ordered without your yes",
    body: "Every order starts as a preview with a confirmation id. Placing it needs that id, and it stops working if the cart changes.",
  },
  {
    title: "Big orders ask twice",
    body: "Above your usual budget, or above ₹2,000, the amount has to be confirmed again before the order goes through.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col items-start gap-5 pt-6">
        <p className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold tracking-wide text-orange-800 uppercase">
          Food delivery for AI assistants
        </p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Tell an assistant what you feel like eating. Twiggy keeps it safe.
        </h1>
        <p className="max-w-2xl text-lg text-stone-600">
          Twiggy delivers in six cities. Order by chatting with Genie, our own assistant, or connect any AI assistant
          over MCP. Your diet, allergens and budget live in your profile and are enforced on every order.
        </p>
        <div className="flex gap-3">
          <Link href="/genie" className="btn btn-primary">
            Order with Genie
          </Link>
          <Link href="/signup" className="btn btn-quiet">
            Create an account
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {PROMISES.map((promise) => (
          <div key={promise.title} className="card">
            <h2 className="font-semibold">{promise.title}</h2>
            <p className="mt-2 text-sm text-stone-600">{promise.body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

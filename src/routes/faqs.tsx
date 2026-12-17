import { createFileRoute } from "@tanstack/react-router";
import { NavMenu } from "@/components/NavMenu";

export const Route = createFileRoute("/faqs")({
  head: () => ({
    meta: [
      { title: "FAQs — Lanaria Studio" },
      {
        name: "description",
        content:
          "Answers to common questions about Lanaria Studio canvases, thread brands, sizing and ordering.",
      },
      { property: "og:title", content: "FAQs — Lanaria Studio" },
      {
        property: "og:description",
        content:
          "Answers to common questions about Lanaria Studio canvases, thread brands, sizing and ordering.",
      },
    ],
  }),
  component: FaqsPage,
});

const FAQS = [
  {
    q: "Which thread brands do you support?",
    a: "Appletons Tapestry Wool, DMC Perle Cotton (Size 5), Silk & Ivory, Pepper Pot Silk and Planet Earth Silk. Each palette is grouped by colour family inside the designer.",
  },
  {
    q: "How accurate are the thread colours on screen?",
    a: "Close, but not perfect. Some colours are matched from photographs of the thread, and every screen shows colour slightly differently, so a shade can look a little lighter, darker or warmer than the real skein. Before buying thread for a whole project, check your colours against real skeins or the manufacturer's shade card.",
  },
  {
    q: "What's included in each plan?",
    a: "Free: 5 AI pictures to try Lanaria, available for 7 days, and up to 2 saved designs made from your own picture or a blank canvas. Stitcher, £4.99 a month: 30 AI pictures a month, which is roughly 6 to 10 finished designs, as most designs take a few tries to get just right. Studio, £9.99 a month: 80 AI pictures a month, roughly 16 to 26 designs. Both paid plans include unlimited charting of your own pictures and every design tool. Every chart can use up to 60 colours. Pay annually and get two months free.",
  },
  {
    q: "What happens to AI pictures I don't use?",
    a: "Unused AI pictures carry over to the next month, up to one extra month's worth. If you need more, extra packs of 20 for £3.99 or 60 for £7.99 never expire.",
  },
  {
    q: "Can I cancel or get a refund?",
    a: "You can cancel at any time, and your plan stays active until the end of the period you've paid for. If you cancel within 14 days of paying and have used no more than the free plan allows (5 AI pictures and 2 designs from your own pictures), you get a full refund. If you've used more in those 14 days, we refund the price less a fair share for what you've used. After 14 days there is no refund, but you keep access until your plan ends.",
  },
  {
    q: "How do I choose the canvas size?",
    a: "Set your finished width and height in Step 07 (Canvas Specification). We calculate the stitch grid for you based on your chosen mesh count.",
  },
  {
    q: "What happens after I place my order?",
    a: "We print your design onto your chosen canvas, double-check the colour mapping against your selected palette and ship it ready to stitch. We will also email you a downloadable stitch map on the day of dispatch to accompany the physical copy of it that will come with your canvas. ",
  },
];

function FaqsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-[#6B1E2E] text-[#F4EFE0]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
          <h1
            className="text-3xl tracking-tight font-black"
            style={{ fontFamily: "'IM Fell DW Pica SC', serif" }}
          >
            T e s s e l l a &nbsp; S t u d i o
          </h1>
          <NavMenu />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12">
        <h2 className="font-serif text-4xl">FAQs</h2>
        <dl className="mt-8 space-y-6">
          {FAQS.map((item) => (
            <div key={item.q} className="rounded-md border border-border bg-card p-5">
              <dt className="font-serif text-lg">{item.q}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {item.a}
              </dd>
            </div>
          ))}
        </dl>
      </main>
    </div>
  );
}

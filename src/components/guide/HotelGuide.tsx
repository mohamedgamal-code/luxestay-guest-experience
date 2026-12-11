import Link from "next/link";
import {
  Utensils,
  Sparkles,
  Car,
  ConciergeBell,
  ArrowRight,
} from "lucide-react";

interface GuideItem {
  title: string;
  description: string;
  time: string;
  icon: React.ReactNode;
  tag: string;
}

const GUIDE_ITEMS: GuideItem[] = [
  {
    title: "Dim Sum Parlour & Tea Room",
    description:
      "Hand-folded har gow, roasted duck broth, and single-origin Wuyi oolongs served in our mezzanine salon.",
    time: "07:00 – 01:00",
    icon: <Utensils size={20} strokeWidth={1.6} />,
    tag: "Culinary",
  },
  {
    title: "Cedar Sauna & Quiet Gym",
    description:
      "Western red cedar dry sauna, cold rain showers, and curated strength equipment open exclusively to residents.",
    time: "Open 24 Hours",
    icon: <Sparkles size={20} strokeWidth={1.6} />,
    tag: "Wellness",
  },
  {
    title: "YVR Private Transfers",
    description:
      "Chauffeured electric sedan transfers between Vancouver International Airport and 142 East Pender Street.",
    time: "By Arrangement",
    icon: <Car size={20} strokeWidth={1.6} />,
    tag: "Arrivals",
  },
  {
    title: "Neighbourhood Concierge",
    description:
      "Private gongfu tea tastings, Rennie Museum appointments, and late-evening tables along Keefer Street.",
    time: "24/7 Front Desk",
    icon: <ConciergeBell size={20} strokeWidth={1.6} />,
    tag: "Chinatown",
  },
];

export default function HotelGuide() {
  return (
    <section id="amenities" className="py-16 md:py-24 bg-surface scroll-mt-20">
      <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col gap-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="flex flex-col gap-2 max-w-xl">
            <span className="font-label text-label-md text-secondary uppercase">
              House Amenities &amp; Services
            </span>
            <h2 className="font-headline text-display-md-mobile md:text-display-md text-on-surface text-balance">
              Thoughtful hospitality from morning mist to midnight.
            </h2>
          </div>

          <Link
            href="/guide"
            className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface px-6 py-2.5 font-body text-label-lg transition-colors duration-150 self-start md:self-auto"
          >
            <span>Neighbourhood Guide</span>
            <ArrowRight className="h-4 w-4 text-secondary" />
          </Link>
        </div>

        {/* 4-Column Architectural Card Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
          {GUIDE_ITEMS.map((item) => (
            <article
              key={item.title}
              className="h-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col justify-between gap-6 transition-colors duration-150 hover:border-primary"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-secondary uppercase">
                    {item.tag}
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-surface-container-low text-primary border border-outline-variant/60">
                    {item.icon}
                  </div>
                </div>

                <h3 className="font-body text-title-lg text-on-surface">
                  {item.title}
                </h3>

                <p className="font-body text-body-md text-on-surface-variant text-pretty">
                  {item.description}
                </p>
              </div>

              <span className="font-label text-label-sm text-on-surface-variant uppercase tabular-nums pt-3 border-t border-outline-variant">
                {item.time}
              </span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
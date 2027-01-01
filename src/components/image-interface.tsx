"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { CSSProperties } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Image as ImageIcon,
  Search,
  X,
} from "lucide-react";

type AppTheme = "Dark" | "Light";
interface ImageInterfaceProps {
  onBack?: () => void;
  onGenerationPanelOpen?: () => void;
}
type ImageTab = "templates" | "my-images";

type ImageTemplate = {
  // Supplied by the backend when user activity/trending rankings are connected.
  id: string;
  name: string;
  category: string;
  image: string;
  trending?: boolean;
};

// Frontend catalogue previews. The catalogue can be replaced by backend data later.
const BASE_IMAGE_TEMPLATES: ImageTemplate[] = [
  {
    id: "cinematic-portrait",
    name: "Cinematic Portrait",
    category: "Portrait",
    image: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "dreamscape-worlds",
    name: "Dreamscape Worlds",
    category: "Fantasy",
    image: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "product-studio",
    name: "Product Studio",
    category: "Product photography",
    image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "editorial-fashion",
    name: "Editorial Fashion",
    category: "Fashion",
    image: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "minimal-poster",
    name: "Minimal Poster",
    category: "Graphic design",
    image: "https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "travel-postcard",
    name: "Travel Postcard",
    category: "Travel",
    image: "https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "interior-refresh",
    name: "Interior Refresh",
    category: "Interior design",
    image: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "golden-hour",
    name: "Golden Hour Portrait",
    category: "Portrait",
    image: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "architecture-study",
    name: "Architecture Study",
    category: "Architecture",
    image: "https://images.unsplash.com/photo-1487958449943-2429e8be8625?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "food-editorial",
    name: "Food Editorial",
    category: "Food photography",
    image: "https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "retro-film",
    name: "Retro Film",
    category: "Vintage",
    image: "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "botanical-art",
    name: "Botanical Art",
    category: "Illustration",
    image: "https://images.unsplash.com/photo-1497250681960-ef046c08a56e?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "streetwear-editorial",
    name: "Streetwear Editorial",
    category: "Fashion",
    image: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "soft-studio-headshot",
    name: "Soft Studio Headshot",
    category: "Portrait",
    image: "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "mountain-escape",
    name: "Mountain Escape",
    category: "Landscape",
    image: "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "coastal-dream",
    name: "Coastal Dream",
    category: "Landscape",
    image: "https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "modern-living-room",
    name: "Modern Living Room",
    category: "Interior design",
    image: "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "product-luxe",
    name: "Luxury Product Shot",
    category: "Product photography",
    image: "https://images.unsplash.com/photo-1503602642458-232111445657?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "coffee-campaign",
    name: "Coffee Campaign",
    category: "Product photography",
    image: "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "editorial-food",
    name: "Editorial Food",
    category: "Food photography",
    image: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "minimal-workspace",
    name: "Minimal Workspace",
    category: "Interior design",
    image: "https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "urban-architecture",
    name: "Urban Architecture",
    category: "Architecture",
    image: "https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "spring-florals",
    name: "Spring Florals",
    category: "Illustration",
    image: "https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "abstract-colour",
    name: "Abstract Colour",
    category: "Abstract art",
    image: "https://images.unsplash.com/photo-1541701494587-cb58502866ab?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "night-sky",
    name: "Night Sky",
    category: "Fantasy",
    image: "https://images.unsplash.com/photo-1462331940025-496dfbfc7564?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "classic-watch",
    name: "Classic Watch Ad",
    category: "Product photography",
    image: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "sport-campaign",
    name: "Sport Campaign",
    category: "Advertising",
    image: "https://images.unsplash.com/photo-1538805060514-97d9cc17730c?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "film-still",
    name: "Cinematic Film Still",
    category: "Cinematic",
    image: "https://images.unsplash.com/photo-1478720568477-152d9b164e26?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "desert-journey",
    name: "Desert Journey",
    category: "Travel",
    image: "https://images.unsplash.com/photo-1509316785289-025f5b846b35?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "architecture-lines",
    name: "Architectural Lines",
    category: "Architecture",
    image: "https://images.unsplash.com/photo-1511818966892-d7d671e672a2?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "weekend-lookbook",
    name: "Weekend Lookbook",
    category: "Fashion",
    image: "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "fresh-pasta",
    name: "Fresh Pasta Story",
    category: "Food photography",
    image: "https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "serene-bedroom",
    name: "Serene Bedroom",
    category: "Interior design",
    image: "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "ocean-postcard",
    name: "Ocean Postcard",
    category: "Travel",
    image: "https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "monochrome-portrait",
    name: "Monochrome Portrait",
    category: "Portrait",
    image: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "dessert-editorial",
    name: "Dessert Editorial",
    category: "Food photography",
    image: "https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "wellness-campaign",
    name: "Wellness Campaign",
    category: "Lifestyle",
    image: "https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "ceramic-objects",
    name: "Ceramic Objects",
    category: "Product photography",
    image: "https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "creative-workspace",
    name: "Creative Workspace",
    category: "Interior design",
    image: "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "summer-lifestyle",
    name: "Summer Lifestyle",
    category: "Lifestyle",
    image: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "sculptural-vase",
    name: "Sculptural Vase",
    category: "Product photography",
    image: "https://images.unsplash.com/photo-1578500494198-246f612d3b3d?auto=format&fit=crop&w=900&q=85",
  },
  {
    id: "city-editorial",
    name: "City Editorial",
    category: "Urban photography",
    image: "https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=900&q=85",
  },
];


// Additional curated frontend presets. These are catalogue records with their own
// names/categories and visual previews; the backend can replace this static data later.
const EXTRA_TEMPLATE_DEFINITIONS: Array<[string, string, string]> = [
  ["Studio Headshot", "Portrait", "1508214751196-bcfd4ca60f91"],
  ["Natural Light Portrait", "Portrait", "1494790108377-be9c29b29330"],
  ["Editorial Close-Up", "Portrait", "1524504388940-b1c1722653e1"],
  ["Modern Profile Portrait", "Portrait", "1531123897727-8f129e1688ce"],
  ["Enchanted Valley", "Fantasy", "1500534623283-312aade485b7"],
  ["Celestial Realm", "Fantasy", "1464822759023-fed622ff2c3b"],
  ["Mystic Mountains", "Fantasy", "1501785888041-af3ef285b470"],
  ["Floating Kingdom", "Fantasy", "1511497584788-876760111969"],
  ["Moonlit Forest", "Fantasy", "1470252649378-9c29740c9fa8"],
  ["Dreamlike Horizon", "Fantasy", "1451187580459-43490279c0fa"],
  ["Luxury Skincare Campaign", "Product photography", "1556228720-195a672e8a03"],
  ["Minimal Tech Product", "Product photography", "1526170375885-4d8ecf77b99f"],
  ["Runway Editorial", "Fashion", "1539109136881-3be0616acf4b"],
  ["Street Style Lookbook", "Fashion", "1483985988355-763728e1935b"],
  ["Soft Couture Portrait", "Fashion", "1529139574466-a303027c1d8"],
  ["Monochrome Lookbook", "Fashion", "1490481651871-ab68de25d43d"],
  ["Seasonal Fashion Story", "Fashion", "1515886657613-9f3515b0c78f"],
  ["Bold Typography Poster", "Graphic design", "1541701494587-cb58502866ab"],
  ["Minimal Event Poster", "Graphic design", "1494438639946-1ebd1d20bf85"],
  ["Geometric Brand Poster", "Graphic design", "1513364776144-60967b0f800f"],
  ["Gradient Editorial Cover", "Graphic design", "1549490349-8643362247b5"],
  ["Modern Magazine Cover", "Graphic design", "1550859492-d5da9d8e45f3"],
  ["Retro Print Layout", "Graphic design", "1541961017774-22349e4a1262"],
  ["Creative Campaign Layout", "Graphic design", "1500530855697-b586d89ba3ee"],
  ["Alpine Escape", "Travel", "1501785888041-af3ef285b470"],
  ["Island Getaway", "Travel", "1500375592092-40eb2168fd21"],
  ["Desert Road Trip", "Travel", "1509316785289-025f5b846b35"],
  ["Mountain Postcard", "Travel", "1464822759023-fed622ff2c3b"],
  ["Coastal Weekend", "Travel", "1518837695005-2083093ee35b"],
  ["Japandi Living Space", "Interior design", "1600607687939-ce8a6c2518c"],
  ["Scandinavian Bedroom", "Interior design", "1615874959474-d609969a20ed"],
  ["Warm Minimal Kitchen", "Interior design", "1600566753086-00f18fb6b3ea"],
  ["Modern Glass House", "Architecture", "1486406146926-c627a92ad1ab"],
  ["Urban Geometry", "Architecture", "1480714378408-67cf0d13bc1b"],
  ["Concrete Minimalism", "Architecture", "1511818966892-d7d671e672a2"],
  ["Contemporary Facade", "Architecture", "1487958449943-2429e8be8625"],
  ["City Skyline Study", "Architecture", "1519501025264-65ba15a82390"],
  ["Rustic Breakfast Editorial", "Food photography", "1498837167922-ddd27525d352"],
  ["Fresh Salad Campaign", "Food photography", "1547592180-85f173990554"],
  ["Gourmet Plating", "Food photography", "1476224203421-9ac39bcb3327"],
  ["Bakery Window Story", "Food photography", "1509440159596-0249088772ff"],
  ["Analog Film Portrait", "Vintage", "1492684223066-81342ee5ff30"],
  ["Retro Roadside Scene", "Vintage", "1500534623283-312aade485b7"],
  ["70s Colour Editorial", "Vintage", "1519608487953-e999c86e7455"],
  ["Vintage Travel Print", "Vintage", "1470770841072-f978cf4d019e"],
  ["Classic Film Frame", "Vintage", "1478720568477-152d9b164e26"],
  ["Old Town Postcard", "Vintage", "1519501025264-65ba15a82390"],
  ["Warm Grain Photography", "Vintage", "1500648767791-00dcc994a43e"],
  ["Botanical Sketchbook", "Illustration", "1501004318641-b39e6451bec6"],
  ["Floral Illustration", "Illustration", "1490750967868-88aa4486c946"],
  ["Whimsical Nature Art", "Illustration", "1468327768560-75b778cbb551"],
  ["Colourful Garden Study", "Illustration", "1497250681960-ef046c08a56e"],
  ["Soft Watercolour Scene", "Illustration", "1470252649378-9c29740c9fa8"],
  ["Playful Organic Shapes", "Illustration", "1541701494587-cb58502866ab"],
  ["Misty Mountain Range", "Landscape", "1464822759023-fed622ff2c3b"],
  ["Golden Coastline", "Landscape", "1500375592092-40eb2168fd21"],
  ["Quiet Lake Reflection", "Landscape", "1501785888041-af3ef285b470"],
  ["Open Countryside", "Landscape", "1500530855697-b586d89ba3ee"],
  ["Stormy Ocean Scene", "Landscape", "1518837695005-2083093ee35b"],
  ["Snow Peak Panorama", "Landscape", "1519681393784-d120267933ba"],
  ["Fluid Colour Forms", "Abstract art", "1549490349-8643362247b5"],
  ["Geometric Abstraction", "Abstract art", "1513364776144-60967b0f800f"],
  ["Organic Colour Study", "Abstract art", "1541701494587-cb58502866ab"],
  ["Minimal Texture Art", "Abstract art", "1550859492-d5da9d8e45f3"],
  ["Bold Contemporary Canvas", "Abstract art", "1541961017774-22349e4a1262"],
  ["Soft Gradient Artwork", "Abstract art", "1494438639946-1ebd1d20bf85"],
  ["Sculptural Abstract Forms", "Abstract art", "1579783902614-a3fb3927b6a5"],
  ["Sportswear Campaign", "Advertising", "1538805060514-97d9cc17730c"],
  ["Premium Watch Campaign", "Advertising", "1523275335684-37898b6baf30"],
  ["Coffee Brand Campaign", "Advertising", "1495474472287-4d71bcdd2085"],
  ["Beauty Product Launch", "Advertising", "1556228720-195a672e8a03"],
  ["Lifestyle Brand Ad", "Advertising", "1544367567-0f2fcb009e0b"],
  ["Outdoor Brand Poster", "Advertising", "1500534623283-312aade485b7"],
  ["Modern Product Billboard", "Advertising", "1542291026-7eec264c27ff"],
  ["Wide Cinema Still", "Cinematic", "1478720568477-152d9b164e26"],
  ["Noir City Frame", "Cinematic", "1519501025264-65ba15a82390"],
  ["Epic Sky Sequence", "Cinematic", "1462331940025-496dfbfc7564"],
  ["Golden Hour Film Still", "Cinematic", "1500530855697-b586d89ba3ee"],
  ["Atmospheric Road Scene", "Cinematic", "1500534314209-a25ddb2bd429"],
  ["Moody Portrait Frame", "Cinematic", "1508214751196-bcfd4ca60f91"],
  ["Night Drive Sequence", "Cinematic", "1519608487953-e999c86e7455"],
  ["Morning Routine Story", "Lifestyle", "1470252649378-9c29740c9fa8"],
  ["Wellness Editorial", "Lifestyle", "1544367567-0f2fcb009e0b"],
  ["Weekend Moments", "Lifestyle", "1500648767791-00dcc994a43e"],
  ["Outdoor Living Campaign", "Lifestyle", "1500534623283-312aade485b7"],
  ["Everyday Essentials", "Lifestyle", "1497366216548-37526070297c"],
  ["Summer Moodboard", "Lifestyle", "1490481651871-ab68de25d43d"],
  ["Neon City Nights", "Urban photography", "1519608487953-e999c86e7455"],
  ["Downtown Architecture", "Urban photography", "1486406146926-c627a92ad1ab"],
  ["Street Crossing", "Urban photography", "1524230572899-a752b3835840"],
  ["City From Above", "Urban photography", "1519501025264-65ba15a82390"],
  ["Urban Lines", "Urban photography", "1480714378408-67cf0d13bc1b"],
  ["Metropolitan Morning", "Urban photography", "1518005020951-eccb494ad742"],
  ["Night Skyline", "Urban photography", "1519608487953-e999c86e7455"],
];

const IMAGE_TEMPLATES: ImageTemplate[] = [
  ...BASE_IMAGE_TEMPLATES,
  ...EXTRA_TEMPLATE_DEFINITIONS.map(([name, category, photoId]) => ({
    id: `catalog-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
    name,
    category,
    image: `https://images.unsplash.com/photo-${photoId}?auto=format&fit=crop&w=900&q=85`,
  })),
];

function readAppTheme(): AppTheme {
  if (typeof document === "undefined") return "Light";
  const selected = document.documentElement.getAttribute(
    "data-scessaai-app-theme",
  );
  if (selected === "Dark" || selected === "Light") return selected;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "Dark"
    : "Light";
}

function TemplateCard({
  template,
  selected,
  dark,
  onSelect,
}: {
  template: ImageTemplate;
  selected: boolean;
  dark: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(template.id)}
      aria-pressed={selected}
      aria-label={`Select ${template.name} template`}
      className="group w-full min-w-0 text-left outline-none"
    >
      <div
        className={`relative aspect-square overflow-hidden rounded-[26px] border transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_10px_30px_rgba(0,0,0,0.16)] ${
          selected
            ? dark
              ? "border-white ring-2 ring-white/70 ring-offset-2 ring-offset-[#09090b]"
              : "border-neutral-900 ring-2 ring-neutral-900/20 ring-offset-2 ring-offset-white"
            : dark
              ? "border-white/10"
              : "border-black/[0.07]"
        }`}
      >
        <img
          src={template.image}
          alt={`${template.name} template preview`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.045]"
          style={{ backgroundColor: dark ? "#27272a" : "#e5e5e5" }}
          onError={(event) => {
            event.currentTarget.style.opacity = "0";
          }}
        />

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/[0.04]" />

        {template.trending ? (
          <span className="absolute left-3 top-3 rounded-full border border-white/20 bg-black/40 px-2.5 py-1 text-[10px] font-medium tracking-wide text-white backdrop-blur-md">
            Trending
          </span>
        ) : null}

        {selected ? (
          <span className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-white text-neutral-950 shadow-lg">
            <Check size={15} strokeWidth={2.5} />
          </span>
        ) : null}
      </div>

      <div className="px-1 pb-1 pt-3">
        <p
          className={`truncate text-[13px] font-semibold tracking-[-0.01em] ${
            dark ? "text-neutral-100" : "text-neutral-900"
          }`}
        >
          {template.name}
        </p>
        <p className="mt-1 truncate text-[11px] text-neutral-500">
          {template.category}
        </p>
      </div>
    </button>
  );
}

function TemplateSection({
  title,
  description,
  templates,
  dark,
  selectedTemplate,
  onSelect,
  onViewAll,
  emptyMessage,
}: {
  title: string;
  description: string;
  templates: ImageTemplate[];
  dark: boolean;
  selectedTemplate: string | null;
  onSelect: (id: string) => void;
  onViewAll: () => void;
  emptyMessage: string;
}) {
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  } | null>(null);
  const wasDraggedRef = useRef(false);
  const [scrollState, setScrollState] = useState({ canScrollLeft: false, canScrollRight: false });

  const updateScrollState = useCallback(() => {
    const element = carouselRef.current;
    if (!element) return;
    setScrollState({
      canScrollLeft: element.scrollLeft > 2,
      canScrollRight: element.scrollLeft + element.clientWidth < element.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    const element = carouselRef.current;
    if (!element) return;

    updateScrollState();
    element.addEventListener("scroll", updateScrollState, { passive: true });
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updateScrollState)
      : null;
    observer?.observe(element);
    return () => {
      element.removeEventListener("scroll", updateScrollState);
      observer?.disconnect();
    };
  }, [templates.length, updateScrollState]);

  const scrollCarousel = (direction: -1 | 1) => {
    const element = carouselRef.current;
    if (!element) return;
    element.scrollBy({
      left: direction * Math.max(260, Math.round(element.clientWidth * 0.78)),
      behavior: "smooth",
    });
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const element = event.currentTarget;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: element.scrollLeft,
      moved: false,
    };
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional; normal scrolling still works without it.
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    if (Math.abs(deltaX) > 5) {
      drag.moved = true;
      wasDraggedRef.current = true;
    }
    if (drag.moved) {
      event.preventDefault();
      event.currentTarget.scrollLeft = drag.startScrollLeft - deltaX;
    }
  };

  const finishPointerDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    updateScrollState();
  };

  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-3 flex min-w-0 items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-semibold tracking-[-0.025em]">
            {title}
          </h2>
          <p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
            {description}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => scrollCarousel(-1)}
            disabled={!scrollState.canScrollLeft}
            aria-label={`Scroll ${title} left`}
            title="Scroll left"
            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
              dark
                ? "border-white/10 text-neutral-300 hover:bg-white/10"
                : "border-black/10 text-neutral-600 hover:bg-black/5"
            }`}
          >
            <ChevronLeft size={17} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={() => scrollCarousel(1)}
            disabled={!scrollState.canScrollRight}
            aria-label={`Scroll ${title} right`}
            title="Scroll right"
            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
              dark
                ? "border-white/10 text-neutral-300 hover:bg-white/10"
                : "border-black/10 text-neutral-600 hover:bg-black/5"
            }`}
          >
            <ChevronRight size={17} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={onViewAll}
            className={`ml-1 rounded-full px-3 py-2 text-[12px] font-semibold transition-colors ${
              dark
                ? "text-neutral-200 hover:bg-white/10"
                : "text-neutral-700 hover:bg-black/5"
            }`}
          >
            View
          </button>
        </div>
      </div>

      {templates.length ? (
        <div
          ref={carouselRef}
          role="region"
          aria-label={`${title} template previews`}
          className="flex min-w-0 gap-4 overflow-x-auto overscroll-x-contain snap-x snap-mandatory pb-3 pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden cursor-grab select-none active:cursor-grabbing"
          style={{ touchAction: "pan-y", scrollBehavior: "smooth" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointerDrag}
          onPointerCancel={finishPointerDrag}
          onClickCapture={(event) => {
            if (wasDraggedRef.current) {
              event.preventDefault();
              event.stopPropagation();
              wasDraggedRef.current = false;
            }
          }}
        >
          {templates.map((template) => (
            <div key={template.id} className="w-[158px] shrink-0 snap-start sm:w-[184px] lg:w-[198px]">
              <TemplateCard
                template={template}
                selected={selectedTemplate === template.id}
                dark={dark}
                onSelect={onSelect}
              />
            </div>
          ))}
        </div>
      ) : (
        <p
          className={`rounded-[18px] border px-4 py-6 text-[13px] ${
            dark
              ? "border-white/10 bg-[#151518] text-neutral-400"
              : "border-black/[0.06] bg-white text-neutral-500"
          }`}
        >
          {emptyMessage}
        </p>
      )}
    </section>
  );
}

export default function ImageInterface({ onBack }: ImageInterfaceProps) {
  const [theme, setTheme] = useState<AppTheme>(() => readAppTheme());
  const [openingLoaderVisible, setOpeningLoaderVisible] = useState(true);
  const [activeTab, setActiveTab] = useState<ImageTab>("templates");
  const [search, setSearch] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [viewAllCategory, setViewAllCategory] = useState<string | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => setTheme(readAppTheme());

    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-scessaai-app-theme"],
    });
    media.addEventListener?.("change", syncTheme);

    return () => {
      observer.disconnect();
      media.removeEventListener?.("change", syncTheme);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setOpeningLoaderVisible(false), 380);
    return () => window.clearTimeout(timer);
  }, []);

  const dark = theme === "Dark";
  const normalizedSearch = search.trim().toLowerCase();

  const filteredTemplates = useMemo(() => {
    if (!normalizedSearch) return IMAGE_TEMPLATES;
    return IMAGE_TEMPLATES.filter((template) =>
      `${template.name} ${template.category}`
        .toLowerCase()
        .includes(normalizedSearch),
    );
  }, [normalizedSearch]);

  const trendingTemplates = filteredTemplates.filter(
    (template) => template.trending,
  );

  // Build category sections from the available catalogue. Backend catalogue data
  // can replace IMAGE_TEMPLATES later without changing the interface structure.
  const categorySections = useMemo(() => {
    const categories = Array.from(
      new Set(IMAGE_TEMPLATES.map((template) => template.category)),
    );

    return categories
      .map((category) => ({
        category,
        templates: filteredTemplates.filter(
          (template) => template.category === category,
        ),
      }))
      .filter((section) => section.templates.length > 0);
  }, [filteredTemplates]);

  const rootStyle = {
    "--image-background": dark ? "#09090b" : "#ffffff",
    "--image-surface": dark ? "#18181b" : "#ffffff",
    "--image-border": dark
      ? "rgba(244, 244, 245, 0.48)"
      : "rgba(23, 23, 23, 0.16)",
    "--image-text": dark ? "#f4f4f5" : "#171717",
    "--image-muted": dark ? "#a1a1aa" : "#737373",
    "--image-pill-track": dark ? "#27272a" : "#f0f0f0",
  } as CSSProperties;

  return (
    <div
      data-scessaai-image-theme={theme}
      style={rootStyle}
      aria-busy={openingLoaderVisible}
      className={`relative min-h-full w-full overflow-x-hidden overflow-y-auto transition-colors duration-200 ${
        dark ? "bg-[#09090b] text-neutral-100" : "bg-white text-neutral-900"
      }`}
    >
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-16 pt-8 max-sm:pt-[60px] sm:px-8 sm:pt-10 lg:px-10">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[25px] font-semibold tracking-[-0.045em] sm:text-[30px]">
              Create images
            </h1>
            <p className={`mt-1 text-[13px] leading-5 sm:text-[14px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
              Explore templates or revisit the images you have created.
            </p>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Close Images"
              title="Close"
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${dark ? "border-[#3f3f46] bg-[#18181b] text-neutral-300 hover:bg-[#303036]" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"}`}
            >
              <X size={18} strokeWidth={1.8} />
            </button>
          )}
        </header>

        <div className="mb-8 flex w-full flex-col items-start gap-3">
          <label
            className="library-search-field flex h-[52px] w-full min-w-0 items-center gap-2 rounded-full border border-[var(--image-border)] bg-[var(--image-surface)] px-3 pl-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-[var(--image-text)]/25 focus-within:shadow-[0_0_0_3px_rgba(128,128,128,0.06)]"
          >
            <Search size={17} className="shrink-0 text-[var(--image-muted)]" strokeWidth={1.9} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onFocus={() => {
                if (activeTab !== "templates") setActiveTab("templates");
              }}
              placeholder="Search templates"
              aria-label="Search image templates"
              autoComplete="off"
              className="h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] text-[var(--image-text)] outline-none placeholder:text-[var(--image-muted)]"
            />
            {search ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--image-muted)] transition-colors hover:bg-[var(--image-pill-track)] hover:text-[var(--image-text)]"
              >
                <X size={16} strokeWidth={1.8} />
              </button>
            ) : null}
          </label>

          <div
            role="tablist"
            aria-label="Image library sections"
            className="flex w-full min-w-0 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "templates"}
              onClick={() => { setActiveTab("templates"); setViewAllCategory(null); }}
              className={`inline-flex h-9 shrink-0 items-center justify-center rounded-full border px-4 text-[12px] font-medium leading-none whitespace-nowrap transition-colors duration-150 ${
                activeTab === "templates"
                  ? dark
                    ? "border-[#71717a] bg-[#27272a] text-neutral-100"
                    : "border-[#c7c7c7] bg-white text-neutral-900"
                  : dark
                    ? "border-transparent bg-transparent text-neutral-400 hover:text-neutral-100"
                    : "border-transparent bg-transparent text-neutral-500 hover:text-neutral-900"
              }`}
            >
              Templates
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "my-images"}
              onClick={() => { setActiveTab("my-images"); setViewAllCategory(null); }}
              className={`inline-flex h-9 shrink-0 items-center justify-center rounded-full border px-4 text-[12px] font-medium leading-none whitespace-nowrap transition-colors duration-150 ${
                activeTab === "my-images"
                  ? dark
                    ? "border-[#71717a] bg-[#27272a] text-neutral-100"
                    : "border-[#c7c7c7] bg-white text-neutral-900"
                  : dark
                    ? "border-transparent bg-transparent text-neutral-400 hover:text-neutral-100"
                    : "border-transparent bg-transparent text-neutral-500 hover:text-neutral-900"
              }`}
            >
              My Images
            </button>
          </div>
        </div>

        {activeTab === "templates" ? (
          viewAllCategory ? (
            <section aria-label={`${viewAllCategory} template directory`}>
              <div className="mb-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setViewAllCategory(null)}
                  aria-label="Back to template categories"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    dark
                      ? "border-white/10 text-neutral-200 hover:bg-white/10"
                      : "border-black/10 text-neutral-700 hover:bg-black/5"
                  }`}
                >
                  <ChevronLeft size={18} />
                </button>
                <div className="min-w-0">
                  <h2 className="text-[20px] font-semibold tracking-[-0.03em]">
                    {viewAllCategory}
                  </h2>
                  <p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
                    Browse the full {viewAllCategory.toLowerCase()} template catalogue.
                  </p>
                </div>
              </div>

              <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                {(viewAllCategory === "Trending"
                  ? trendingTemplates
                  : filteredTemplates.filter((template) => template.category === viewAllCategory)
                ).map((template) => (
                  <TemplateCard
                    key={template.id}
                    template={template}
                    selected={selectedTemplate === template.id}
                    dark={dark}
                    onSelect={setSelectedTemplate}
                  />
                ))}
              </div>

              {(viewAllCategory === "Trending" ? trendingTemplates : filteredTemplates.filter((template) => template.category === viewAllCategory)).length === 0 ? (
                <p className={`rounded-[18px] border px-4 py-6 text-[13px] ${
                  dark ? "border-white/10 bg-[#151518] text-neutral-400" : "border-black/[0.06] bg-white text-neutral-500"
                }`}>
                  {viewAllCategory === "Trending"
                    ? "Trending templates will appear here when activity data is connected."
                    : "No templates match your search."}
                </p>
              ) : null}
            </section>
          ) : (
            <div className="space-y-10">
              <TemplateSection
                title="Trending"
                description="Templates people are exploring right now."
                templates={trendingTemplates}
                dark={dark}
                selectedTemplate={selectedTemplate}
                onSelect={setSelectedTemplate}
                onViewAll={() => setViewAllCategory("Trending")}
                emptyMessage={normalizedSearch
                  ? "No trending templates match your search."
                  : "Trending templates will appear here when activity data is connected."}
              />

              {categorySections.map(({ category, templates }) => (
                <TemplateSection
                  key={category}
                  title={category}
                  description={`Explore ${category.toLowerCase()} templates.`}
                  templates={templates}
                  dark={dark}
                  selectedTemplate={selectedTemplate}
                  onSelect={setSelectedTemplate}
                  onViewAll={() => setViewAllCategory(category)}
                  emptyMessage={`No ${category.toLowerCase()} templates match your search.`}
                />
              ))}
            </div>
          )
        ) : (
          <section aria-labelledby="my-images-heading">
            <div className="mb-5">
              <h2
                id="my-images-heading"
                className="text-[17px] font-semibold tracking-[-0.025em]"
              >
                My Images
              </h2>
              <p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
                Your generated images will appear here when image history is connected.
              </p>
            </div>

            <div
              className={`flex min-h-[340px] flex-col items-center justify-center rounded-[24px] border px-6 py-12 text-center ${
                dark
                  ? "border-white/[0.08] bg-[#151518]"
                  : "border-black/[0.06] bg-white"
              }`}
            >
              <div
                className={`mb-4 flex h-[58px] w-[58px] items-center justify-center rounded-[19px] ${
                  dark
                    ? "bg-white/[0.07] text-neutral-300"
                    : "bg-neutral-100 text-neutral-600"
                }`}
              >
                <ImageIcon size={25} strokeWidth={1.6} />
              </div>
              <h3 className="text-[15px] font-semibold">No images yet</h3>
              <p className={`mt-2 max-w-[340px] text-[12px] leading-5 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
                Images you generate with ScessaAI will appear here once your image
                history is connected, ready to view and revisit.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("templates")}
                className="mt-5 rounded-full bg-white px-5 py-2.5 text-[12px] font-semibold text-neutral-950 shadow-sm transition-colors hover:bg-neutral-200"
              >
                Explore templates
              </button>
            </div>
          </section>
        )}
      </div>
      {openingLoaderVisible && (
        <div
          className={`absolute inset-0 z-[80] flex items-center justify-center ${dark ? "bg-[#09090b]" : "bg-[#fafafa]"}`}
          role="status"
          aria-label="Loading Images"
        >
          <img
            src={dark ? "/icons/scessaai-logo-white.svg" : "/icons/scessa-logo-loader.svg"}
            alt=""
            aria-hidden="true"
            width={76}
            height={76}
            className="h-[76px] w-[76px] select-none object-contain"
            style={{ animation: "scessaImagesLogoSpin 3200ms linear infinite" }}
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = "/icons/scessa-logo.svg";
              event.currentTarget.style.filter = dark ? "brightness(0) invert(1)" : "none";
            }}
          />
          <style>{`@keyframes scessaImagesLogoSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        </div>
      )}
    </div>
  );
}
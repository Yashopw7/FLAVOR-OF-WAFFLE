import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Plus, Search, SlidersHorizontal } from 'lucide-react';
import { GENERATED_IMAGES } from '../data/initialMenu';
import type { Product, ProductCategory } from '../types/shop';
import { formatINR } from '../utils/pricing';
import { WaffleImage } from './WaffleImage';

gsap.registerPlugin(ScrollTrigger);

interface MenuShowcaseProps {
  products: Product[];
  onQuickAdd: (product: Product) => void;
  onSelectProduct: (product: Product) => void;
}

type CategoryFilter = 'All' | ProductCategory;

const CATEGORY_SPOTLIGHTS: {
  category: ProductCategory;
  heading: string;
  tagline: string;
  image: string;
  priceRange: string;
}[] = [
  {
    category: 'Popsicle',
    heading: 'Waffle Popsicles',
    tagline: 'Bite-friendly chocolate-dipped waffle popsicles for quick cravings.',
    image: GENERATED_IMAGES.oreo,
    priceRange: '₹60 – ₹120',
  },
  {
    category: 'Waffle',
    heading: 'Belgian Waffles',
    tagline: 'Crisp outside, cloud-soft inside, finished with generous melted spreads.',
    image: GENERATED_IMAGES.biscoff,
    priceRange: '₹140 – ₹180',
  },
  {
    category: 'Stick Waffle',
    heading: 'Stick Waffles',
    tagline: 'Full-length golden stick waffles drenched end-to-end in gourmet cocoa.',
    image: GENERATED_IMAGES.kitkat,
    priceRange: '₹140 – ₹210',
  },
];

export function MenuShowcase({
  products,
  onQuickAdd,
  onSelectProduct,
}: MenuShowcaseProps) {
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const sectionRef = useRef<HTMLElement | null>(null);

  const counts = useMemo(() => {
    return {
      All: products.length,
      Popsicle: products.filter((p) => p.category === 'Popsicle').length,
      Waffle: products.filter((p) => p.category === 'Waffle').length,
      'Stick Waffle': products.filter((p) => p.category === 'Stick Waffle').length,
    };
  }, [products]);

  const unconfirmedCount = useMemo(
    () => products.filter((p) => !p.priceConfirmedByOwner).length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((product) => {
      if (activeCategory !== 'All' && product.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q) ||
        product.description.toLowerCase().includes(q)
      );
    });
  }, [products, activeCategory, searchQuery]);

  // Subtle ScrollTrigger reveal for category spotlights
  useEffect(() => {
    if (
      !sectionRef.current ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      return;
    }
    const ctx = gsap.context(() => {
      gsap.from('[data-spotlight-card="true"]', {
        y: 24,
        opacity: 0,
        duration: 0.55,
        stagger: 0.1,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-spotlight-grid="true"]',
          start: 'top 86%',
          once: true,
        },
      });
    }, sectionRef);
    return () => ctx.revert();
  }, []);

  const categoriesToRender: ProductCategory[] =
    activeCategory === 'All'
      ? ['Popsicle', 'Waffle', 'Stick Waffle']
      : [activeCategory];

  return (
    <section
      id="menu"
      ref={sectionRef}
      aria-label="Complete waffle menu"
      className="relative bg-[#FAF4EC] text-[#1E120D] py-16 sm:py-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10">
        {/* Editorial Section Heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-10 border-b border-[#1E120D]/12">
          <div>
            <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#7C4F2B] mb-2">
              Complete Collection
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-[#1E120D] [text-wrap:balance]">
              Three Craft Formats, {products.length} Flavours.
            </h2>
          </div>
          <p className="text-sm sm:text-base text-[#4B3429] max-w-md leading-relaxed">
            Tap any creation to view full details and add custom toppings. All prices are shown in INR.
            {unconfirmedCount > 0 && (
              <span className="block text-xs text-[#7C4F2B] mt-1">
                Note: Initial menu prices are marked for final shop-owner confirmation in the Admin Dashboard.
              </span>
            )}
          </p>
        </div>

        {/* Image-Led Category Spotlights (Non-generic visual entry into the 3 formats) */}
        <div
          data-spotlight-grid="true"
          className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-10 mb-14"
        >
          {CATEGORY_SPOTLIGHTS.map((spot) => {
            const isSelected = activeCategory === spot.category;
            return (
              <button
                key={spot.category}
                type="button"
                data-spotlight-card="true"
                onClick={() =>
                  setActiveCategory(isSelected ? 'All' : spot.category)
                }
                className={`group relative overflow-hidden rounded-2xl text-left aspect-[16/10] cursor-pointer transition-transform duration-300 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C4F2B] ${
                  isSelected ? 'ring-2 ring-[#7C4F2B] ring-offset-2 ring-offset-[#FAF4EC]' : ''
                }`}
              >
                <WaffleImage
                  src={spot.image}
                  alt={spot.heading}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#140B08]/90 via-[#140B08]/40 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 text-[#FAF4EC]">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#E7BC7E] mb-1">
                    <span>{counts[spot.category]} items</span>
                    <span className="font-mono tabular-nums">{spot.priceRange}</span>
                  </div>
                  <h3 className="font-display text-2xl font-semibold tracking-tight">
                    {spot.heading}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#E9DCCB]/85 mt-1 line-clamp-2">
                    {spot.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Sticky Filter & Search Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-10">
          <div
            role="tablist"
            aria-label="Filter menu by category"
            className="flex flex-wrap items-center gap-1.5 p-1 bg-[#EFE5D8] rounded-xl w-fit"
          >
            {(['All', 'Popsicle', 'Waffle', 'Stick Waffle'] as CategoryFilter[]).map(
              (cat) => {
                const active = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveCategory(cat)}
                    className={`px-4 py-2 min-h-[40px] rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#1E120D] text-[#FAF4EC] shadow-sm'
                        : 'text-[#4B3429] hover:text-[#1E120D]'
                    }`}
                  >
                    {cat}{' '}
                    <span className="font-mono tabular-nums text-xs opacity-75 ml-1">
                      ({counts[cat]})
                    </span>
                  </button>
                );
              }
            )}
          </div>

          <div className="relative w-full md:w-72">
            <Search
              className="w-4 h-4 text-[#6B4E3D] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="menu-search" className="sr-only">
              Search waffle menu
            </label>
            <input
              id="menu-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Nutella, Oreo, Biscoff..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[42px] rounded-xl bg-white border border-[#1E120D]/12 text-sm text-[#1E120D] placeholder:text-[#8A6D5C] focus:outline-none focus:border-[#7C4F2B]"
            />
          </div>
        </div>

        {/* Menu Sections */}
        {filteredProducts.length === 0 ? (
          <div className="py-16 text-center border border-[#1E120D]/10 rounded-2xl bg-white/60">
            <p className="font-display text-xl text-[#1E120D]">No matching items found.</p>
            <p className="text-sm text-[#5D4335] mt-1">
              Try another flavour keyword or reset the category filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveCategory('All');
                setSearchQuery('');
              }}
              className="mt-4 px-5 py-2.5 rounded-full bg-[#1E120D] text-[#FAF4EC] text-sm font-medium hover:bg-[#352017] transition-colors cursor-pointer"
            >
              Show All {products.length} Items
            </button>
          </div>
        ) : (
          <div className="space-y-16">
            {categoriesToRender.map((categoryName, sectionIndex) => {
              const items = filteredProducts.filter((p) => p.category === categoryName);
              if (items.length === 0) return null;
              return (
                <div
                  key={categoryName}
                  id={`category-${categoryName.toLowerCase().replace(/\s+/g, '-')}`}
                  data-testid={`menu-category-${categoryName.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  <div className="flex items-baseline justify-between gap-4 border-b border-[#1E120D]/12 pb-3 mb-7">
                    <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#1E120D]">
                      0{sectionIndex + 1}. {categoryName}
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#6B4E3D]">
                      {items.length} {items.length === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>

                  {/* Image-Led Editorial Product Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                    {items.map((product) => (
                      <article
                        key={product.id}
                        data-testid={`product-card-${product.id}`}
                        className="group flex flex-col bg-white rounded-2xl overflow-hidden border border-[#1E120D]/8 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(30,18,13,0.08)]"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product)}
                          aria-label={`View details and customize ${product.name} ${product.category}`}
                          className="relative aspect-[4/3] w-full overflow-hidden bg-[#1D100B] cursor-pointer text-left"
                        >
                          <WaffleImage
                            src={product.image}
                            alt={`${product.name} ${product.category}`}
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                          {!product.available && (
                            <div className="absolute inset-0 bg-[#140B08]/70 flex items-center justify-center">
                              <span className="text-xs font-semibold tracking-wider uppercase text-[#FAF4EC]">
                                Currently Unavailable
                              </span>
                            </div>
                          )}
                        </button>

                        <div className="p-4 flex flex-col flex-1 justify-between gap-4">
                          <div>
                            <div className="flex items-center justify-between gap-2 text-xs text-[#7C4F2B] mb-1">
                              <span>{product.category}</span>
                              {!product.priceConfirmedByOwner && (
                                <span className="text-[11px] text-[#8A6D5C]">
                                  Owner to confirm
                                </span>
                              )}
                            </div>

                            <div className="flex items-baseline justify-between gap-2">
                              <h4 className="font-display text-base font-semibold text-[#1E120D] leading-snug truncate">
                                <button
                                  type="button"
                                  onClick={() => onSelectProduct(product)}
                                  className="text-left hover:text-[#7C4F2B] transition-colors cursor-pointer"
                                >
                                  {product.name}
                                </button>
                              </h4>
                              <span className="font-mono tabular-nums text-[15px] font-semibold text-[#1E120D] shrink-0">
                                {formatINR(product.price)}
                              </span>
                            </div>

                            <p className="text-xs sm:text-[13px] text-[#5D4335] mt-1.5 line-clamp-2 leading-relaxed">
                              {product.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-[#1E120D]/8">
                            <button
                              type="button"
                              disabled={!product.available}
                              onClick={() => onQuickAdd(product)}
                              aria-label={`Add ${product.name} ${product.category} to bag`}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Add to Bag</span>
                            </button>
                            <button
                              type="button"
                              disabled={!product.available}
                              onClick={() => onSelectProduct(product)}
                              aria-label={`Customize ${product.name} ${product.category}`}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-[#1E120D]/15 text-[#1E120D] text-xs font-semibold hover:bg-[#F5ECE0] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Customize</span>
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

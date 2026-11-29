import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { Draggable } from 'gsap/Draggable';
import { ArrowDownRight, ChevronLeft, ChevronRight, SlidersHorizontal, ShoppingBag } from 'lucide-react';
import { FEATURED_FLAVOURS } from '../data/initialMenu';
import type { Product } from '../types/shop';
import { formatINR } from '../utils/pricing';
import { WaffleImage } from './WaffleImage';

gsap.registerPlugin(Draggable);

interface FlavourHeroProps {
  products: Product[];
  onQuickAdd: (product: Product) => void;
  onCustomize: (product: Product) => void;
}

interface FloatingParticle {
  id: number;
  x: number;
  y: number;
  size: number;
  rotate: number;
  duration: number;
  delay: number;
  shape: 'drop' | 'shard' | 'crumb';
}

const PARTICLES: FloatingParticle[] = [
  { id: 1, x: 10, y: 20, size: 12, rotate: 18, duration: 4.8, delay: 0.1, shape: 'shard' },
  { id: 2, x: 86, y: 18, size: 14, rotate: -24, duration: 5.4, delay: 0.4, shape: 'drop' },
  { id: 3, x: 14, y: 74, size: 10, rotate: 40, duration: 5.1, delay: 0.8, shape: 'crumb' },
  { id: 4, x: 88, y: 72, size: 15, rotate: -14, duration: 4.5, delay: 0.2, shape: 'shard' },
  { id: 5, x: 26, y: 14, size: 8, rotate: 12, duration: 6.0, delay: 0.6, shape: 'drop' },
  { id: 6, x: 74, y: 84, size: 9, rotate: 30, duration: 5.6, delay: 0.3, shape: 'crumb' },
  { id: 7, x: 6, y: 48, size: 11, rotate: -32, duration: 4.9, delay: 0.5, shape: 'drop' },
  { id: 8, x: 93, y: 46, size: 10, rotate: 22, duration: 5.3, delay: 0.9, shape: 'crumb' },
];

export function FlavourHero({ products, onQuickAdd, onCustomize }: FlavourHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgRef = useRef<HTMLDivElement | null>(null);
  const waffleCardRef = useRef<HTMLDivElement | null>(null);
  const infoRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const particlesRef = useRef<HTMLDivElement | null>(null);

  const isAnimatingRef = useRef(false);
  const activeIndexRef = useRef(0);
  const pointerStartXRef = useRef<number | null>(null);

  const flavourCount = FEATURED_FLAVOURS.length;
  const activeFlavour = FEATURED_FLAVOURS[activeIndex];

  const activeProduct = useMemo(() => {
    return (
      products.find((p) => p.id === activeFlavour.productId) ||
      products.find((p) => p.featuredSlug === activeFlavour.slug) ||
      products.find((p) => p.category === 'Waffle') ||
      products[0]
    );
  }, [products, activeFlavour]);

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const transitionToIndex = useCallback(
    (nextIdx: number, direction: 1 | -1) => {
      const normalized = ((nextIdx % flavourCount) + flavourCount) % flavourCount;
      if (normalized === activeIndexRef.current || isAnimatingRef.current) return;

      const waffleEl = waffleCardRef.current;
      const infoEl = infoRef.current;
      const titleEl = titleRef.current;

      if (prefersReducedMotion() || !waffleEl || !infoEl || !titleEl) {
        activeIndexRef.current = normalized;
        setActiveIndex(normalized);
        return;
      }

      isAnimatingRef.current = true;
      setIsTransitioning(true);

      const exitX = direction > 0 ? -150 : 150;
      const enterX = direction > 0 ? 150 : -150;

      const tl = gsap.timeline({
        onComplete: () => {
          isAnimatingRef.current = false;
          setIsTransitioning(false);
        },
      });

      tl.to(waffleEl, {
        x: exitX,
        opacity: 0,
        scale: 0.86,
        rotate: direction > 0 ? -9 : 9,
        duration: 0.28,
        ease: 'power2.in',
      })
        .to(
          [infoEl, titleEl],
          {
            y: 12,
            opacity: 0,
            duration: 0.2,
            ease: 'power2.in',
          },
          0
        )
        .add(() => {
          activeIndexRef.current = normalized;
          setActiveIndex(normalized);
        })
        .set(waffleEl, {
          x: enterX,
          opacity: 0,
          scale: 0.86,
          rotate: direction > 0 ? 9 : -9,
        })
        .set([infoEl, titleEl], { y: -10, opacity: 0 })
        .to(waffleEl, {
          x: 0,
          opacity: 1,
          scale: 1,
          rotate: 0,
          duration: 0.45,
          ease: 'power3.out',
        })
        .to(
          [titleEl, infoEl],
          {
            y: 0,
            opacity: 1,
            duration: 0.36,
            stagger: 0.06,
            ease: 'power3.out',
          },
          '-=0.32'
        );
    },
    [flavourCount]
  );

  const handleNext = useCallback(() => {
    transitionToIndex(activeIndexRef.current + 1, 1);
  }, [transitionToIndex]);

  const handlePrev = useCallback(() => {
    transitionToIndex(activeIndexRef.current - 1, -1);
  }, [transitionToIndex]);

  // Smooth GSAP background colour transition
  useEffect(() => {
    if (!bgRef.current) return;
    if (prefersReducedMotion()) {
      bgRef.current.style.backgroundColor = activeFlavour.bgColor;
      return;
    }
    gsap.to(bgRef.current, {
      backgroundColor: activeFlavour.bgColor,
      duration: 0.65,
      ease: 'power2.out',
    });
  }, [activeFlavour.bgColor]);

  // Continuous ambient floating motion for particles (GPU transform only)
  useEffect(() => {
    if (!particlesRef.current || prefersReducedMotion()) return;
    const nodes = particlesRef.current.querySelectorAll('[data-particle="true"]');
    const ctx = gsap.context(() => {
      nodes.forEach((node, idx) => {
        const p = PARTICLES[idx % PARTICLES.length];
        gsap.to(node, {
          y: idx % 2 === 0 ? -16 : 16,
          x: idx % 3 === 0 ? 10 : -10,
          rotation: p.rotate + (idx % 2 === 0 ? 16 : -16),
          duration: p.duration,
          delay: p.delay,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      });
    }, particlesRef);
    return () => ctx.revert();
  }, []);

  // GSAP Draggable on the waffle showcase for mouse + touch dragging
  useEffect(() => {
    const waffleEl = waffleCardRef.current;
    if (!waffleEl) return;

    const draggableInstances = Draggable.create(waffleEl, {
      type: 'x',
      inertia: false,
      allowNativeTouchScrolling: true,
      dragClickables: false,
      onDrag() {
        if (isAnimatingRef.current) return;
        const clamped = Math.max(-140, Math.min(140, this.x));
        gsap.set(waffleEl, {
          rotate: clamped * 0.05,
        });
      },
      onDragEnd() {
        if (isAnimatingRef.current) {
          gsap.set(waffleEl, { x: 0, rotate: 0 });
          return;
        }
        if (this.x < -55) {
          gsap.set(waffleEl, { x: 0, rotate: 0 });
          handleNext();
        } else if (this.x > 55) {
          gsap.set(waffleEl, { x: 0, rotate: 0 });
          handlePrev();
        } else {
          gsap.to(waffleEl, {
            x: 0,
            rotate: 0,
            duration: 0.35,
            ease: 'power3.out',
          });
        }
      },
    });

    return () => {
      draggableInstances.forEach((d) => d.kill());
    };
  }, [handleNext, handlePrev]);

  // Keyboard arrow navigation when hero is visible
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (window.scrollY > window.innerHeight * 0.85) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev]);

  // Subtle pointer parallax for desktop depth
  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReducedMotion() || isAnimatingRef.current || !waffleCardRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    gsap.to(waffleCardRef.current, {
      y: ny * 12,
      rotateY: nx * 6,
      rotateX: -ny * 6,
      duration: 0.5,
      ease: 'power2.out',
      overwrite: 'auto',
    });
  };

  const handleStageMouseLeave = () => {
    if (!waffleCardRef.current || isAnimatingRef.current) return;
    gsap.to(waffleCardRef.current, {
      y: 0,
      rotateX: 0,
      rotateY: 0,
      duration: 0.6,
      ease: 'power2.out',
      overwrite: 'auto',
    });
  };

  // Fallback touch swipe on stage wrapper for effortless mobile swiping
  const handleTouchStart = (e: React.TouchEvent) => {
    pointerStartXRef.current = e.touches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (pointerStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? pointerStartXRef.current;
    const delta = endX - pointerStartXRef.current;
    pointerStartXRef.current = null;
    if (delta < -48) handleNext();
    else if (delta > 48) handlePrev();
  };

  return (
    <section
      id="flavours"
      ref={bgRef}
      aria-label="Featured waffle flavours interactive showcase"
      data-testid="flavour-hero"
      data-active-flavour={activeFlavour.slug}
      className="relative min-h-[calc(100vh-4rem)] w-full overflow-hidden flex flex-col justify-between transition-colors"
      style={{ backgroundColor: activeFlavour.bgColor }}
      onMouseMove={handleStageMouseMove}
      onMouseLeave={handleStageMouseLeave}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Dynamic radial studio lighting glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{ background: activeFlavour.bgGradient }}
      />

      {/* Ambient floating chocolate & caramel particles */}
      <div
        ref={particlesRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {PARTICLES.map((p, idx) => {
          const color = activeFlavour.particleColors[idx % 3];
          return (
            <div
              key={p.id}
              data-particle="true"
              className="absolute will-change-transform opacity-75"
              style={{
                left: `${p.x}%`,
                top: `${p.y}%`,
                transform: `rotate(${p.rotate}deg)`,
              }}
            >
              {p.shape === 'drop' && (
                <svg width={p.size} height={p.size * 1.3} viewBox="0 0 12 16" fill="none">
                  <path
                    d="M6 0.5C6 0.5 11 6.8 11 10.5C11 13.26 8.76 15.5 6 15.5C3.24 15.5 1 13.26 1 10.5C1 6.8 6 0.5 6 0.5Z"
                    fill={color}
                  />
                </svg>
              )}
              {p.shape === 'shard' && (
                <div
                  style={{
                    width: p.size,
                    height: p.size * 0.75,
                    backgroundColor: color,
                    borderRadius: '2px',
                  }}
                />
              )}
              {p.shape === 'crumb' && (
                <div
                  style={{
                    width: p.size * 0.75,
                    height: p.size * 0.75,
                    backgroundColor: color,
                    borderRadius: '9999px',
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Main Showcase Container */}
      <div
        ref={stageRef}
        className="relative z-10 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-10 pt-8 pb-6 sm:pt-10 lg:pt-12 flex-1 flex flex-col justify-between"
      >
        {/* Top Hero Editorial Headline Row */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#FAF4EC]/10 pb-5">
          <div className="max-w-2xl">
            <p className="text-xs sm:text-sm font-medium tracking-[0.14em] uppercase text-[#E9DCCB]/75 mb-2">
              Kavesar, Thane West · Every Bite, A Little Happiness
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[3.1rem] leading-[1.08] font-semibold text-[#FAF4EC] [text-wrap:balance]">
              Waffles that make every moment sweeter.
            </h1>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 lg:gap-6">
            <p className="text-sm sm:text-base text-[#E9DCCB]/85 max-w-xs">
              Discover your favourite chocolate experience. Swipe or drag to explore six signature waffles.
            </p>
            <a
              href="#menu"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#FAF4EC] hover:text-[#D49B54] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <span>Explore Menu</span>
              <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Center Interactive Stage: Giant Waffle + Oversized Flavour Headline + Controls */}
        <div className="relative grid grid-cols-1 lg:grid-cols-12 items-center gap-6 lg:gap-4 my-6 lg:my-4">
          {/* Left Flavour Column */}
          <div className="lg:col-span-4 order-2 lg:order-1 flex flex-col items-start">
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#E9DCCB]/70 mb-2">
              <span>0{activeIndex + 1} / 0{flavourCount}</span>
              <span aria-hidden="true">·</span>
              <span>Signature Waffle</span>
            </div>

            <h2
              ref={titleRef}
              className="font-display text-4xl sm:text-5xl xl:text-[3.75rem] leading-[1.02] font-semibold tracking-tight [text-wrap:balance]"
              style={{ color: activeFlavour.textAccent }}
            >
              {activeFlavour.displayLabel}
            </h2>

            <div ref={infoRef} className="mt-4 space-y-4 w-full">
              <p className="text-sm font-medium text-[#FAF4EC]/90">
                {activeFlavour.subtitle}
              </p>
              <p className="text-sm sm:text-[15px] leading-relaxed text-[#E9DCCB]/80 max-w-md">
                {activeProduct?.description || activeFlavour.notes}
              </p>

              {/* Unboxed tasting metadata with dot separators */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#E9DCCB]/70 pt-1">
                {activeFlavour.ingredientTags.map((tag, i) => (
                  <span key={tag} className="inline-flex items-center gap-2">
                    {i > 0 && <span aria-hidden="true">·</span>}
                    <span>{tag}</span>
                  </span>
                ))}
              </div>

              {/* Price + Primary Actions */}
              {activeProduct && (
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <div className="mr-2">
                    <span className="block text-[11px] text-[#E9DCCB]/65">Waffle Price</span>
                    <span className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-[#FAF4EC]">
                      {formatINR(activeProduct.price)}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={!activeProduct.available}
                    onClick={() => onQuickAdd(activeProduct)}
                    className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-full bg-[#D49B54] text-[#140B08] text-sm font-semibold hover:bg-[#E7BC7E] active:scale-[0.98] disabled:opacity-50 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                    <span>{activeProduct.available ? 'Order Now' : 'Sold Out'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!activeProduct.available}
                    onClick={() => onCustomize(activeProduct)}
                    className="inline-flex items-center gap-2 px-4 py-3 min-h-[44px] rounded-full border border-[#FAF4EC]/25 text-[#FAF4EC] text-sm font-medium hover:bg-[#FAF4EC]/10 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                    <span>Customize</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Center Giant Photorealistic Waffle Stage */}
          <div className="lg:col-span-5 order-1 lg:order-2 flex flex-col items-center justify-center relative">
            <div
              className="relative flex items-center justify-center w-full max-w-[460px] lg:max-w-[540px] aspect-square select-none"
              style={{ perspective: '1000px' }}
            >
              {/* Soft spotlight halo behind waffle */}
              <div
                aria-hidden="true"
                className="absolute inset-8 rounded-full blur-3xl opacity-40 transition-colors duration-700"
                style={{ backgroundColor: activeFlavour.accentColor }}
              />

              {/* Draggable Hero Waffle with soft radial vignette feather */}
              <div
                ref={waffleCardRef}
                role="group"
                aria-label={`${activeFlavour.displayLabel} interactive waffle preview. Drag or swipe left or right to switch flavours.`}
                className="relative z-10 w-[92%] sm:w-[94%] aspect-square cursor-grab active:cursor-grabbing will-change-transform"
              >
                <WaffleImage
                  src={activeFlavour.heroImage}
                  alt={`${activeFlavour.displayLabel} Belgian waffle with suspended chocolate drips`}
                  loading="eager"
                  className="w-full h-full object-cover pointer-events-none select-none drop-shadow-[0_28px_50px_rgba(0,0,0,0.6)]"
                  style={{
                    WebkitMaskImage:
                      'radial-gradient(circle at 50% 50%, #000 56%, rgba(0,0,0,0.85) 64%, transparent 73%)',
                    maskImage:
                      'radial-gradient(circle at 50% 50%, #000 56%, rgba(0,0,0,0.85) 64%, transparent 73%)',
                  }}
                />
              </div>

              {/* Left / Right Swipe Arrows */}
              <button
                type="button"
                onClick={handlePrev}
                disabled={isTransitioning}
                aria-label="Previous waffle flavour"
                className="absolute left-0 sm:-left-3 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-[#140B08]/75 border border-[#FAF4EC]/20 text-[#FAF4EC] flex items-center justify-center hover:bg-[#D49B54] hover:text-[#140B08] hover:border-[#D49B54] transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D49B54]"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                disabled={isTransitioning}
                aria-label="Next waffle flavour"
                className="absolute right-0 sm:-right-3 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-[#140B08]/75 border border-[#FAF4EC]/20 text-[#FAF4EC] flex items-center justify-center hover:bg-[#D49B54] hover:text-[#140B08] hover:border-[#D49B54] transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D49B54]"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <p className="text-[11px] text-[#E9DCCB]/55 -mt-1 tracking-wide">
              Swipe, drag, or use arrow keys · Studio serving suggestion
            </p>
          </div>

          {/* Right Vertical Flavour Selector Rail (Desktop) */}
          <div className="lg:col-span-3 order-3 flex flex-col gap-2">
            <p className="text-xs font-medium text-[#E9DCCB]/65 mb-1 hidden lg:block">
              Six Signature Experiences
            </p>
            <div
              role="tablist"
              aria-label="Select featured waffle flavour"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1.5"
            >
              {FEATURED_FLAVOURS.map((flavour, idx) => {
                const isActive = idx === activeIndex;
                const matched = products.find((p) => p.id === flavour.productId);
                return (
                  <button
                    key={flavour.slug}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() =>
                      transitionToIndex(idx, idx > activeIndexRef.current ? 1 : -1)
                    }
                    className={`w-full text-left px-3.5 py-2.5 min-h-[44px] rounded-xl flex items-center justify-between gap-2 transition-all duration-200 cursor-pointer border ${
                      isActive
                        ? 'bg-[#FAF4EC]/12 border-[#D49B54]/60 text-[#FAF4EC]'
                        : 'bg-transparent border-[#FAF4EC]/8 text-[#E9DCCB]/70 hover:bg-[#FAF4EC]/6 hover:text-[#FAF4EC]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-[11px] tabular-nums opacity-65 shrink-0">
                        0{idx + 1}
                      </span>
                      <span className="text-xs sm:text-sm font-medium truncate">
                        {flavour.displayLabel}
                      </span>
                    </span>
                    {matched && (
                      <span className="font-mono text-xs tabular-nums text-[#E7BC7E] shrink-0">
                        {formatINR(matched.price)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Quiet Editorial Bar */}
        <div className="border-t border-[#FAF4EC]/10 pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#E9DCCB]/70">
          <div className="flex flex-wrap items-center gap-3">
            <span>40 Handcrafted Items</span>
            <span aria-hidden="true">·</span>
            <span>Popsicles from ₹60</span>
            <span aria-hidden="true">·</span>
            <span>Belgian Waffles from ₹140</span>
            <span aria-hidden="true">·</span>
            <span>Stick Waffles from ₹140</span>
          </div>
          <span>Freshly baked to order · WhatsApp &amp; Manual UPI</span>
        </div>
      </div>
    </section>
  );
}

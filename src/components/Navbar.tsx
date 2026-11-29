import { useState } from 'react';
import { Menu, ShoppingBag, X } from 'lucide-react';
import type { ShopSettings } from '../types/shop';
import { isSafeMediaUrl } from '../utils/pricing';

interface NavbarProps {
  settings: ShopSettings;
  cartCount: number;
  onOpenCart: () => void;
  onNavigateHome: () => void;
}

export function Navbar({ settings, cartCount, onOpenCart, onNavigateHome }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { href: '#flavours', label: 'Flavours' },
    { href: '#menu', label: 'Menu' },
    { href: '#story', label: 'Story' },
    { href: '#visit', label: 'Visit' },
  ];

  return (
    <header className="sticky top-0 z-40 h-16 bg-[#140B08]/85 backdrop-blur-md border-b border-[#FAF4EC]/10">
      <div className="max-w-[1360px] mx-auto h-full px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#flavours"
          onClick={(e) => {
            e.preventDefault();
            onNavigateHome();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="flex items-center gap-2.5 font-display text-lg sm:text-xl font-semibold tracking-tight text-[#FAF4EC] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D49B54]"
        >
          {settings.logoUrl && isSafeMediaUrl(settings.logoUrl) ? (
            <img
              src={settings.logoUrl}
              alt={settings.shopName}
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded object-cover"
            />
          ) : null}
          <span>{settings.shopName}</span>
        </a>

        {/* Zone 2: 4 Clean Single-Line Nav Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-8 text-sm font-medium text-[#E9DCCB]/80"
        >
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="relative py-1 hover:text-[#FAF4EC] transition-colors duration-200 whitespace-nowrap shrink-0 after:content-[''] after:absolute after:left-0 after:bottom-0 after:w-0 after:h-[1px] after:bg-[#D49B54] hover:after:w-full after:transition-all after:duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D49B54]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            aria-label={`Open shopping bag with ${cartCount} items`}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-full bg-[#D49B54] text-[#140B08] text-sm font-semibold hover:bg-[#E7BC7E] active:scale-[0.98] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FAF4EC]"
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span>Bag</span>
            <span className="font-mono tabular-nums text-xs bg-[#140B08]/15 px-1.5 py-0.5 rounded-full">
              {cartCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-full border border-[#FAF4EC]/15 text-[#FAF4EC] hover:bg-[#FAF4EC]/10 transition-colors cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Navigation */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden bg-[#1A0F0B] border-b border-[#FAF4EC]/10 px-6 py-4 flex flex-col gap-3"
        >
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 text-base font-medium text-[#FAF4EC] hover:text-[#D49B54] transition-colors"
            >
              {link.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

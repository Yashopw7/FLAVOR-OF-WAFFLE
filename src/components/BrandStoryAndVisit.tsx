import { Lock, MapPin, MessageCircle, QrCode, Sparkles } from 'lucide-react';
import { UPLOADED_IMAGES } from '../data/initialMenu';
import type { ShopSettings } from '../types/shop';
import { WaffleImage } from './WaffleImage';

interface BrandStoryAndVisitProps {
  settings: ShopSettings;
  onOpenAdmin: () => void;
}

export function BrandStoryAndVisit({ settings, onOpenAdmin }: BrandStoryAndVisitProps) {
  return (
    <>
      {/* Brand Story & Craftsmanship */}
      <section
        id="story"
        aria-label="About Flavor of Waffle and ordering process"
        className="bg-[#180E0A] text-[#FAF4EC] py-20 sm:py-28 border-t border-[#FAF4EC]/10"
      >
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between gap-8">
              <div>
                <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#D49B54] mb-3">
                  Our Craft · Kavesar, Thane West
                </p>
                <h2 className="font-display text-3xl sm:text-5xl font-semibold leading-[1.08] [text-wrap:balance]">
                  Pressed fresh to order. Finished with warm couverture.
                </h2>
                <p className="text-sm sm:text-base text-[#E9DCCB]/80 mt-5 leading-relaxed max-w-xl">
                  At {settings.shopName}, every waffle iron runs hot on demand—never pre-baked or reheated. Whether you crave a bite-sized chocolate waffle popsicle, a classic golden Belgian waffle, or a hand-held stick waffle drenched in Lotus Biscoff and Nutella, we craft every plate for crisp edges and a tender center.
                </p>
              </div>

              {/* Manual WhatsApp + UPI Workflow */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-[#FAF4EC]/12">
                <div>
                  <span className="font-mono text-xs text-[#D49B54]">01. Build Bag</span>
                  <h3 className="font-display text-lg font-semibold mt-1">
                    Pick &amp; Customize
                  </h3>
                  <p className="text-xs text-[#E9DCCB]/75 mt-1.5 leading-relaxed">
                    Choose from 40 menu items and request your favourite toppings.
                  </p>
                </div>
                <div>
                  <span className="font-mono text-xs text-[#D49B54]">02. WhatsApp</span>
                  <h3 className="font-display text-lg font-semibold mt-1">
                    Send Order Chat
                  </h3>
                  <p className="text-xs text-[#E9DCCB]/75 mt-1.5 leading-relaxed">
                    Tap Send in WhatsApp with your structured itemized bill.
                  </p>
                </div>
                <div>
                  <span className="font-mono text-xs text-[#D49B54]">03. Manual UPI</span>
                  <h3 className="font-display text-lg font-semibold mt-1">
                    Verified by Owner
                  </h3>
                  <p className="text-xs text-[#E9DCCB]/75 mt-1.5 leading-relaxed">
                    Receive our shop UPI QR directly in chat for verified confirmation.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 grid grid-cols-2 gap-4">
              <div className="rounded-2xl overflow-hidden bg-[#24150F] aspect-[3/2]">
                <WaffleImage
                  src={UPLOADED_IMAGES.whiteChoc}
                  alt="White Chocolate Crispy Waffle showcase"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="rounded-2xl overflow-hidden bg-[#24150F] aspect-[3/2]">
                <WaffleImage
                  src={UPLOADED_IMAGES.biscoffPlate}
                  alt="Lotus Biscoff Golden Waffle showcase"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="rounded-2xl overflow-hidden bg-[#24150F] aspect-[3/2]">
                <WaffleImage
                  src={UPLOADED_IMAGES.nutellaPlate}
                  alt="Nutella Decadent Waffle showcase"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="rounded-2xl overflow-hidden bg-[#24150F] aspect-[3/2]">
                <WaffleImage
                  src={UPLOADED_IMAGES.oreoStick}
                  alt="Oreo Stick Waffle showcase"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Visit, Location & Contact Section */}
      <section
        id="visit"
        aria-label="Shop location and contact details"
        className="bg-[#FAF4EC] text-[#1E120D] py-16 sm:py-24 border-t border-[#1E120D]/10"
      >
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5">
              <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#7C4F2B] mb-2">
                Visit &amp; Direct Ordering
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight [text-wrap:balance]">
                Find {settings.shopName} in Thane West.
              </h2>
              <p className="text-sm text-[#5A4033] mt-3 leading-relaxed">
                {settings.upiNote}
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className="p-6 rounded-2xl bg-white border border-[#1E120D]/10">
                <MapPin className="w-5 h-5 text-[#7C4F2B] mb-3" aria-hidden="true" />
                <h3 className="font-display text-lg font-semibold">Shop Location</h3>
                <p className="text-sm text-[#5A4033] mt-2 leading-relaxed">
                  {settings.address}
                </p>
                <p className="text-xs text-[#8A6D5C] mt-3">{settings.openingHours}</p>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-[#1E120D]/10">
                <MessageCircle className="w-5 h-5 text-[#7C4F2B] mb-3" aria-hidden="true" />
                <h3 className="font-display text-lg font-semibold">WhatsApp Desk</h3>
                <p className="text-sm text-[#5A4033] mt-2 font-mono tabular-nums">
                  {settings.whatsappNumber
                    ? `+${settings.whatsappNumber}`
                    : 'To be configured by owner'}
                </p>
                <p className="text-xs text-[#8A6D5C] mt-3">{settings.contactPhone}</p>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-[#1E120D]/10">
                <QrCode className="w-5 h-5 text-[#7C4F2B] mb-3" aria-hidden="true" />
                <h3 className="font-display text-lg font-semibold">Manual UPI</h3>
                <p className="text-sm text-[#5A4033] mt-2 leading-relaxed">
                  Zero gateway surcharges. Pay via shop UPI QR only after order confirmation.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="bg-[#120A07] text-[#E9DCCB]/75 py-10 border-t border-[#FAF4EC]/10">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-display text-lg font-semibold text-[#FAF4EC]">
              {settings.shopName}
            </p>
            <p className="text-xs text-[#E9DCCB]/65 mt-1">
              {settings.tagline} · {settings.address}
            </p>
            <p className="text-[11px] text-[#E9DCCB]/50 mt-2 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>
                Menu photographs shown are studio-generated serving suggestions until replaced with shop photography by the owner.
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs">
            <a href="#flavours" className="hover:text-[#FAF4EC] transition-colors">
              Signature Flavours
            </a>
            <a href="#menu" className="hover:text-[#FAF4EC] transition-colors">
              Full Menu
            </a>
            <a href="#visit" className="hover:text-[#FAF4EC] transition-colors">
              Location
            </a>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 text-[#D49B54] hover:text-[#E7BC7E] transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Owner Admin</span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}

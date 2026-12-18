import { Link, Outlet } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';

export function AuthLayout() {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-50">
      {/* Left Brand Showcase Column (Desktop) */}
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-6 relative overflow-hidden bg-gradient-to-br from-orange-600 via-orange-500 to-amber-600 p-12 text-white flex-col justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[url('https://images.unsplash.com/photo-1452195100486-9cc805987862?auto=format&fit=crop&w=1200&q=80')] bg-cover bg-center opacity-15 mix-blend-luminosity"
        />
        <div className="relative z-10 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 cursor-pointer">
            <div className="h-11 w-11 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center border border-white/25 shadow-lg">
              <UtensilsCrossed className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="font-heading text-xl font-extrabold tracking-tight">
                DeliveryPro
              </span>
              <span className="block text-[10px] uppercase tracking-widest text-orange-100">
                Quesos &amp; Charcutería
              </span>
            </div>
          </Link>
        </div>

        <div className="relative z-10 space-y-6 max-w-lg">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold">
            <Sparkles className="w-4 h-4" />
            <span>Quesos Frescos, Madurados &amp; Charcutería Selecta</span>
          </div>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">
            Lo mejor en quesos y charcutería, fresco y directo a tu puerta.
          </h1>
          <p className="text-orange-50 text-base leading-relaxed">
            Inicia sesión o crea tu cuenta para pedir quesos frescos, madurados,
            jamones, embutidos y tablas artesanales con entrega rápida y
            seguimiento en tiempo real.
          </p>

          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3 text-sm font-medium text-orange-50">
              <ShieldCheck className="w-5 h-5 text-white shrink-0" />
              <span>
                Cadena de frío y productos frescos 100% garantizados con pago
                seguro
              </span>
            </div>
            <div className="flex items-center gap-3 text-sm font-medium text-orange-50">
              <Truck className="w-5 h-5 text-white shrink-0" />
              <span>
                Seguimiento en vivo de tu pedido hasta tu negocio o domicilio
              </span>
            </div>
            <div className="flex items-center gap-3 text-sm font-medium text-orange-50">
              <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
              <span>
                Facturación imprimible (Carta y Tirilla POS 80mm) para hogares y
                restaurantes
              </span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-orange-100/90 flex items-center justify-between border-t border-white/15 pt-6">
          <span>© 2026 DeliveryPro</span>
          <span>Calidad fresca y cadena de frío garantizada</span>
        </div>
      </div>

      {/* Right Form Column */}
      <div className="lg:col-span-7 xl:col-span-6 flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="group inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:border-orange-200 hover:bg-orange-50/60 hover:text-orange-600 transition-all duration-200 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-slate-500 group-hover:text-orange-600 group-hover:-translate-x-0.5 transition-transform duration-200" />
            <span>Volver al inicio</span>
          </Link>
        </div>

        <div className="my-auto py-8 w-full max-w-md mx-auto">
          <Outlet />
        </div>

        <div className="text-center text-xs text-slate-400 dark:text-slate-500">
          DeliveryPro · Quesos frescos, madurados y charcutería de calidad para
          hogares y restaurantes.
        </div>
      </div>
    </div>
  );
}

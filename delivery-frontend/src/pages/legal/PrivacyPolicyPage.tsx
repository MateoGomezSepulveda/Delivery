import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CreditCard,
  Database,
  Lock,
  Mail,
  MapPin,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

const SECTIONS = [
  {
    icon: Database,
    title: '1. Datos que recopilamos',
    body: 'Recopilamos tu nombre, correo electrónico, número de celular, foto de perfil opcional, direcciones de entrega e historial de pedidos para operar tu cuenta, validar tu identidad y coordinar despachos.',
  },
  {
    icon: MapPin,
    title: '2. Ubicación y rastreo en tiempo real',
    body: 'Usamos tu ubicación únicamente para autocompletar direcciones de envío (Clientes) y transmitir la ruta activa de entrega en primer o segundo plano mientras un pedido está en camino (Repartidores). Nunca vendemos datos de ubicación.',
  },
  {
    icon: CreditCard,
    title: '3. Pagos y pasarelas externas',
    body: 'Los pagos en línea se procesan directamente a través de MercadoPago. DeliveryPro no almacena números completos de tarjetas ni códigos CVV; solo guardamos la referencia y el estado del pago.',
  },
  {
    icon: Lock,
    title: '4. Seguridad, almacenamiento y autenticación',
    body: 'Tus contraseñas se cifran con bcrypt, las sesiones usan tokens JWT con rotación, las imágenes se alojan en AWS S3 servidas por HTTPS (CloudFront) y toda comunicación viaja cifrada mediante TLS/HTTPS.',
  },
  {
    icon: Trash2,
    title: '5. Retención y eliminación de cuenta',
    body: 'Puedes eliminar tu cuenta y datos personales en cualquier momento desde la app o desde nuestra página pública de eliminación de cuenta. Al eliminarla, borramos direcciones, carrito, perfil de repartidor, tokens y avatar, y anonimizamos tu usuario conservando únicamente registros contables exigidos por ley.',
  },
];

export function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-orange-600 dark:text-slate-400 dark:hover:text-orange-400 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Volver al catálogo
      </Link>

      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-card space-y-6">
        <div className="flex items-start gap-4 border-b border-slate-100 dark:border-slate-800 pb-6">
          <div className="h-12 w-12 rounded-2xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="font-heading text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Política de Privacidad
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              DeliveryPro (deliveryproo.com) · Última actualización: Diciembre 2026
            </p>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          En <strong>DeliveryPro</strong> protegemos tu privacidad y tratamos tus datos
          personales de forma transparente, únicamente para prestarte el servicio de
          pedidos y entregas a domicilio en web y aplicación móvil.
        </p>

        <div className="space-y-4">
          {SECTIONS.map(({ icon: Icon, title, body }) => (
            <article
              key={title}
              className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 sm:p-5 space-y-2"
            >
              <div className="flex items-center gap-2.5">
                <Icon className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                <h2 className="font-heading text-base font-bold text-slate-900 dark:text-white">
                  {title}
                </h2>
              </div>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {body}
              </p>
            </article>
          ))}
        </div>

        <div className="rounded-2xl border border-orange-200/80 dark:border-orange-900/50 bg-orange-50/60 dark:bg-orange-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Mail className="w-4 h-4 text-orange-600 dark:text-orange-400" />
              Contacto y derechos de privacidad
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Escríbenos a{' '}
              <a
                href="mailto:mateos2090@gmail.com"
                className="font-semibold text-orange-600 dark:text-orange-400 underline"
              >
                mateos2090@gmail.com
              </a>{' '}
              o gestiona tu eliminación directamente en línea.
            </p>
          </div>
          <Link
            to="/delete-account"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-4 py-2.5 transition-colors cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Eliminar mi cuenta
          </Link>
        </div>
      </section>
    </div>
  );
}

# 📱 DeliveryPro Mobile (`delivery-mobile/`)

Aplicación móvil nativa unificada (**Cliente `CLIENT` + Repartidor `DELIVERY` + Panel Admin operativo `ADMIN`**) de la plataforma **DeliveryPro**, construida con **React Native (`0.88`)**, **Expo (`SDK 58`)**, **Expo Router**, **TypeScript**, **TanStack Query v5**, **Zustand** y **`expo-secure-store`** bajo el sistema de diseño `ui-ux-pro-max`.

> El **Dashboard Analytics** financiero permanece exclusivamente en la aplicación Web (`delivery-frontend/`); en móvil `/admin` ofrece confirmación rápida de pedidos a repartidores, gestión CRUD de productos/categorías/cupones y administración de usuarios/solicitudes de repartidores.

---

## 🛠️ Stack Principal

- **Core & Enrutamiento:** React Native `0.88.1`, React `19.3`, Expo `~58.0`, Expo Router (grupos `(auth)`, `(client)`, `(delivery)` y rutas raíz `admin/`, `checkout`, `addresses`, `payments/[status]`, `oauth-callback`).
- **Estilos & Diseño (`ui-ux-pro-max`):** `StyleSheet` nativo de alto rendimiento, `expo-linear-gradient`, tipografías `@expo-google-fonts/outfit` + `@expo-google-fonts/plus-jakarta-sans`, `lucide-react-native` (0 emojis UI), catálogo compacto en **grilla de 2 columnas** con badges translúcidos y estado **Agotado** en escala de grises.
- **Seguridad & Estado:** `expo-secure-store` (JWT cifrados en Keystore/Keychain), Google OAuth 2.0 (GIS Popup en Web + Chrome Custom Tabs con puente `GET /api/v1/auth/oauth/bridge` en Expo Go/Nativo), Axios con cola de *Silent Refresh* (`src/api/axios.client.ts`), TanStack Query v5 (con hidratación optimista del carrito) y Zustand (`AsyncStorage`).
- **Tiempo Real & Sensores:** `socket.io-client` con reconexión por `AppState`, `expo-location` (GPS + geocodificación inversa), `expo-image-picker` (Avatar y Productos S3), `expo-web-browser` (MercadoPago Checkout Pro + OAuth móvil) y `expo-haptics`.
- **Compatibilidad Node 20:** `scripts/node-compat.cjs` + `scripts/run-expo.cjs` habilitan ejecución fluida sobre Node.js `v20.11+` y fijan Metro en el puerto `8082` para evitar colisión con `mongo-express` (`8081`).

---

## 🚀 Inicio Rápido en Desarrollo (Expo Go / Expo Web)

1. Copia `.env.example` a `.env` y coloca la IP LAN Wi-Fi de tu PC + credenciales de Google OAuth:
   ```env
   EXPO_PUBLIC_API_URL=http://192.168.1.7:3000/api/v1
   EXPO_PUBLIC_WS_URL=http://192.168.1.7:3000
   EXPO_PUBLIC_GOOGLE_CLIENT_ID=<TU_GOOGLE_WEB_CLIENT_ID>
   EXPO_PUBLIC_OAUTH_BRIDGE_URL=https://<TU_TUNEL_O_DOMINIO>/api/v1/auth/oauth/bridge
   ```
   > En Expo Web (`http://localhost:8082`), `src/config/env.ts` apunta automáticamente a `http://localhost:3000/api/v1`. Para probar Google Sign-In en celular físico con Expo Go, expón el puerto `3000` con un túnel HTTPS temporal y registra esa URL en Google Cloud Console; al desplegar en producción (Fase 7 AWS) se fija con el dominio HTTPS definitivo de la API.
2. Asegúrate de tener encendido el backend (`docker compose up -d` en la raíz) con `http://localhost:8082` incluido en `ALLOWED_ORIGINS`.
3. Instala dependencias e inicia Metro en el puerto `8082`:
   ```bash
   cd delivery-mobile
   npm install
   npm start -- --clear
   ```
4. Escanea el código QR (`exp://<TU_IP_LAN>:8082`) con **Expo Go** en Android (misma red Wi-Fi) o abre `http://localhost:8082` en navegador.

---

## 🧪 Verificación de Calidad

```bash
# Verificación estricta de TypeScript (0 errores)
npm run typecheck

# Suite de pruebas unitarias (Jest — 6 suites / 19 tests)
npm test
```

---

## 🚀 Roadmap de Despliegue a Producción en Google Play Store (Fases M7 y M8)

Con el **Backend HTTPS ya operativo en AWS (`https://api.deliveryproo.com`)** y el **CDN de imágenes en `https://cdn.deliveryproo.com`**, la ruta oficial de lanzamiento comercial de `delivery-mobile/` (ver detalles completos en [roadmap mobile delivery.md](../docs/roadmap%20mobile%20delivery.md)) comprende:

- **Fase M7 (QA + Compliance Play Store):** suites Jest/RNTL + flujos E2E `Maestro`, banner offline (`NetInfo`), `Sentry`, eliminación de cuenta in-app (`DELETE /api/v1/users/me`) + URLs legales en **`https://deliveryproo.com/privacy`** y **`https://deliveryproo.com/delete-account`**, verificación **+18** / auditoría de catálogo tabaco-alcohol y video demostrativo de `ACCESS_BACKGROUND_LOCATION`.
- **Fase M8 (`M8.1`–`M8.6` — Compilación `.aab` y Lanzamiento):**
  1. Fijar en `eas.json` (`production`) `EXPO_PUBLIC_API_URL=https://api.deliveryproo.com/api/v1`, `EXPO_PUBLIC_WS_URL=https://api.deliveryproo.com` y `EXPO_PUBLIC_OAUTH_BRIDGE_URL=https://api.deliveryproo.com/api/v1/auth/oauth/bridge` (desactivando accesos `__DEV__`).
  2. Conectar `google-services.json` + `FIREBASE_SERVICE_ACCOUNT_JSON` (Secrets Manager), registrar `SHA-1` en Google Cloud Console y cargar `SHA-256` en `ANDROID_SHA256_CERT_FINGERPRINTS` en ECS para `https://api.deliveryproo.com/.well-known/assetlinks.json`.
  3. Compilar con **EAS Build** (`preview` `.apk` para smoke test físico → `production` `.aab` firmado con Play App Signing).
  4. Completar **Google Play Console** (USD 25, Data Safety, ficha gráfica, Prueba Interna → **Prueba Cerrada de 12 testers × 14 días** → Producción `v1.0.0`) y **EAS Update (OTA)** para actualizaciones instantáneas.

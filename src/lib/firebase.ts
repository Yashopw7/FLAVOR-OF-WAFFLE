import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AddOn,
  CustomerRecord,
  Order,
  PaymentRecord,
  Product,
  QueueProjection,
  ShopSettings,
} from '../types/shop';
import { buildQueueProjection } from '../utils/queue';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

export async function signInWithGoogleAdmin(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebaseAdmin(): Promise<void> {
  await signOut(auth);
}

export function subscribeToFirebaseAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

/**
 * Real-time Firestore listener on a non-PII live queue entry keyed by the unguessable trackingToken.
 * Runs alongside Express SSE so customer tracking pages update instantly from either source.
 */
export function subscribeToQueueTracking(
  trackingToken: string,
  onUpdate: (projection: QueueProjection) => void,
  onError?: (info: FirestoreErrorInfo) => void
): Unsubscribe {
  const docPath = `queue/${trackingToken}`;
  const ref = doc(db, 'queue', trackingToken);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onUpdate(snap.data() as QueueProjection);
      }
    },
    (error) => {
      const info = handleFirestoreError(error, OperationType.GET, docPath);
      onError?.(info);
    }
  );
}

/**
 * Admin-only Firestore sync: mirrors the full Flavor of Waffle catalog, settings, orders,
 * non-PII queue projections, payment records, and customers into Cloud Firestore when signed in as owner.
 */
export async function syncAdminStateToFirestore(params: {
  products: Product[];
  addOns: AddOn[];
  settings: ShopSettings;
  orders: Order[];
  paymentRecords: PaymentRecord[];
  customers: CustomerRecord[];
}): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Sign in with Google Admin first to sync with Cloud Firestore.');
  }

  const batch = writeBatch(db);
  const activeCount = params.orders.filter(
    (o) =>
      (o.orderStatus === 'Order Accepted' ||
        o.orderStatus === 'Waiting in Queue' ||
        o.orderStatus === 'Preparing') &&
      o.queueNumber !== null
  ).length;

  try {
    // 1. Categories
    const categories = [
      { id: 'cat-popsicle', name: 'Popsicle', displayOrder: 1, tagline: 'Crisp hand-held waffle popsicles' },
      { id: 'cat-waffle', name: 'Waffle', displayOrder: 2, tagline: 'Signature crisp Belgian waffles' },
      { id: 'cat-stick-waffle', name: 'Stick Waffle', displayOrder: 3, tagline: 'Full-length glazed stick waffles' },
    ];
    for (const cat of categories) {
      batch.set(doc(db, 'categories', cat.id), cat);
    }

    // 2. Products
    for (const product of params.products) {
      batch.set(doc(db, 'products', product.id), {
        id: product.id,
        name: product.name,
        category: product.category,
        price: product.price,
        description: product.description,
        image: product.image,
        available: product.available,
        priceConfirmedByOwner: product.priceConfirmedByOwner,
        isVisualStudioRender: product.isVisualStudioRender,
        ...(product.featuredSlug ? { featuredSlug: product.featuredSlug } : {}),
        updatedAt: new Date().toISOString(),
      });
    }

    // 3. Add-ons
    for (const addon of params.addOns) {
      batch.set(doc(db, 'addons', addon.id), {
        id: addon.id,
        name: addon.name,
        price: addon.price,
        available: addon.available,
        appliesToCategories: addon.appliesToCategories,
        ...(addon.appliesToProductIds ? { appliesToProductIds: addon.appliesToProductIds } : {}),
      });
    }

    // 4. Public Shop Settings (no secrets)
    batch.set(doc(db, 'shop_settings', 'public'), {
      shopName: params.settings.shopName,
      tagline: params.settings.tagline,
      logoUrl: params.settings.logoUrl,
      whatsappNumber: params.settings.whatsappNumber,
      whatsappConfirmed: params.settings.whatsappConfirmed,
      address: params.settings.address,
      contactPhone: params.settings.contactPhone,
      contactEmail: params.settings.contactEmail,
      openingHours: params.settings.openingHours,
      upiNote: params.settings.upiNote,
      upiId: params.settings.upiId,
      upiMerchantName: params.settings.upiMerchantName,
      upiProvider: params.settings.upiProvider,
      avgPrepMinutesPerOrder: params.settings.avgPrepMinutesPerOrder,
      showEstimatedWait: params.settings.showEstimatedWait,
      autoQueueOnAccept: params.settings.autoQueueOnAccept,
      autoSendWhatsapp: params.settings.autoSendWhatsapp,
    });

    // 5. Orders + Non-PII Queue Projections (latest 100 to stay well below 500 batch limit)
    for (const order of params.orders.slice(0, 100)) {
      batch.set(doc(db, 'orders', order.id), {
        id: order.id,
        trackingToken: order.trackingToken,
        ...(order.idempotencyKey ? { idempotencyKey: order.idempotencyKey } : {}),
        customerName: order.customerName,
        customerMobile: order.customerMobile,
        specialInstructions: order.specialInstructions,
        items: order.items,
        subtotal: order.subtotal,
        grandTotal: order.grandTotal,
        hasUnpricedAddOns: order.hasUnpricedAddOns,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        queueNumber: order.queueNumber,
        queuePosition: order.queuePosition,
        ordersAhead: order.ordersAhead,
        paymentRef: order.paymentRef,
        ...(order.paymentNote ? { paymentNote: order.paymentNote } : {}),
        ...(order.utrReference ? { utrReference: order.utrReference } : {}),
        whatsappConsent: order.whatsappConsent,
        notificationLogs: order.notificationLogs,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      });

      const projection = buildQueueProjection(order, activeCount, params.settings, false);
      batch.set(doc(db, 'queue', order.trackingToken), {
        orderId: projection.orderId,
        queueNumber: projection.queueNumber,
        queuePosition: projection.queuePosition,
        ordersAhead: projection.ordersAhead,
        activeQueueCount: projection.activeQueueCount,
        orderStatus: projection.orderStatus,
        paymentStatus: projection.paymentStatus,
        estimatedWaitMinutes: projection.estimatedWaitMinutes,
        grandTotal: projection.grandTotal,
        itemCount: projection.itemCount,
        itemSummary: projection.itemSummary,
        paymentRef: projection.paymentRef,
        updatedAt: projection.updatedAt,
      });
    }

    // 6. Payment Records (latest 100)
    for (const payment of params.paymentRecords.slice(0, 100)) {
      batch.set(doc(db, 'payment_records', payment.id), {
        id: payment.id,
        orderId: payment.orderId,
        paymentRef: payment.paymentRef,
        amount: payment.amount,
        provider: payment.provider,
        status: payment.status,
        ...(payment.utrReference ? { utrReference: payment.utrReference } : {}),
        ...(payment.verifiedBy ? { verifiedBy: payment.verifiedBy } : {}),
        verifiedAt: payment.verifiedAt ?? null,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
      });
    }

    // 7. Customers (latest 100)
    for (const cust of params.customers.slice(0, 100)) {
      batch.set(doc(db, 'customers', cust.id), {
        id: cust.id,
        name: cust.name,
        mobile: cust.mobile,
        orderCount: cust.orderCount,
        whatsappConsent: cust.whatsappConsent,
        lastOrderAt: cust.lastOrderAt,
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_sync');
    throw error;
  }
}

/**
 * Syncs a single order and its non-PII queue projection to Firestore if the admin is signed in with Google.
 */
export async function syncSingleOrderToFirestore(
  order: Order,
  activeQueueCount: number,
  settings: ShopSettings
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await setDoc(doc(db, 'orders', order.id), {
      id: order.id,
      trackingToken: order.trackingToken,
      ...(order.idempotencyKey ? { idempotencyKey: order.idempotencyKey } : {}),
      customerName: order.customerName,
      customerMobile: order.customerMobile,
      specialInstructions: order.specialInstructions,
      items: order.items,
      subtotal: order.subtotal,
      grandTotal: order.grandTotal,
      hasUnpricedAddOns: order.hasUnpricedAddOns,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      queueNumber: order.queueNumber,
      queuePosition: order.queuePosition,
      ordersAhead: order.ordersAhead,
      paymentRef: order.paymentRef,
      ...(order.paymentNote ? { paymentNote: order.paymentNote } : {}),
      ...(order.utrReference ? { utrReference: order.utrReference } : {}),
      whatsappConsent: order.whatsappConsent,
      notificationLogs: order.notificationLogs,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    });

    const projection = buildQueueProjection(order, activeQueueCount, settings, false);
    await setDoc(doc(db, 'queue', order.trackingToken), {
      orderId: projection.orderId,
      queueNumber: projection.queueNumber,
      queuePosition: projection.queuePosition,
      ordersAhead: projection.ordersAhead,
      activeQueueCount: projection.activeQueueCount,
      orderStatus: projection.orderStatus,
      paymentStatus: projection.paymentStatus,
      estimatedWaitMinutes: projection.estimatedWaitMinutes,
      grandTotal: projection.grandTotal,
      itemCount: projection.itemCount,
      itemSummary: projection.itemSummary,
      paymentRef: projection.paymentRef,
      updatedAt: projection.updatedAt,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.id}`);
  }
}

export function subscribeToFirestoreOrders(
  onOrders: (count: number) => void,
  onError?: (info: FirestoreErrorInfo) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'orders'),
    (snap) => {
      onOrders(snap.size);
    },
    (error) => {
      const info = handleFirestoreError(error, OperationType.LIST, 'orders');
      onError?.(info);
    }
  );
}

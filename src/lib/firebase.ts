import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  addDoc,
  getDocsFromServer,
  getDocFromServer,
  doc,
  query,
  orderBy,
  onSnapshot
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// Get Firestore instance using the custom databaseId if provided in config
export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

export const EVENT_TAG = 'ruby-xv-2026';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connectivity to Firestore on boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
if (typeof window !== 'undefined') {
  testConnection();
}

export interface RsvpData {
  id?: string;
  name: string;
  attendance: 'yes' | 'no';
  guestsCount: number;
  dietaryRestrictions?: string;
  busNeeded?: boolean;
  songRequest?: string;
  message?: string;
  eventTag?: string;
  createdAt: string;
}

export interface WishData {
  id?: string;
  name: string;
  message: string;
  eventTag?: string;
  createdAt: string;
}

const DEFAULT_WISHES: WishData[] = [
  {
    id: 'ruby-default-1',
    name: 'Yesenia Abigail Ceballos Eguia',
    message:
      'Hija mía, verte llegar a tus quince años llena mi alma de orgullo y felicidad. Que Dios bendiga cada paso de tu camino hoy y siempre.',
    eventTag: EVENT_TAG,
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString()
  },
  {
    id: 'ruby-default-2',
    name: 'Familia Ceballos Eguia',
    message:
      '¡Muchas felicidades, Ruby! Que esta nueva etapa esté rodeada de alegría, sueños cumplidos y momentos inolvidables.',
    eventTag: EVENT_TAG,
    createdAt: new Date(Date.now() - 86400000).toISOString()
  }
];

function sanitizeFirestoreData<T extends Record<string, any>>(data: T): Record<string, any> {
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

// Save RSVP directly to Firestore (strictly bounded to match firestore.rules)
export async function saveRsvp(data: Omit<RsvpData, 'createdAt'>): Promise<string> {
  const clampedGuests = Math.max(0, Math.min(20, Number(data.guestsCount) || 0));
  const rawPayload = {
    name: data.name.trim().slice(0, 120),
    attendance: data.attendance === 'no' ? 'no' : 'yes',
    guestsCount: data.attendance === 'no' ? 0 : clampedGuests,
    dietaryRestrictions: (data.dietaryRestrictions ?? '').trim().slice(0, 300),
    busNeeded: Boolean(data.busNeeded ?? false),
    songRequest: (data.songRequest ?? '').trim().slice(0, 200),
    message: (data.message ?? '').trim().slice(0, 1000),
    eventTag: EVENT_TAG,
    createdAt: new Date().toISOString()
  };

  try {
    const rsvpCollection = collection(db, 'rsvps');
    const payload = sanitizeFirestoreData(rawPayload);
    const docRef = await addDoc(rsvpCollection, payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'rsvps');
  }
}

// Save Wish directly to Firestore (strictly bounded to match firestore.rules)
export async function saveWish(data: Omit<WishData, 'createdAt'>): Promise<string> {
  const rawPayload = {
    name: data.name.trim().slice(0, 120),
    message: data.message.trim().slice(0, 1000),
    eventTag: EVENT_TAG,
    createdAt: new Date().toISOString()
  };

  try {
    const wishesCollection = collection(db, 'wishes');
    const payload = sanitizeFirestoreData(rawPayload);
    const docRef = await addDoc(wishesCollection, payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'wishes');
  }
}

// Subscribe to real-time Wishes scoped to Ruby's XV Años
export function subscribeWishes(callback: (wishes: WishData[]) => void) {
  callback(DEFAULT_WISHES);

  try {
    const wishesCollection = collection(db, 'wishes');
    const q = query(wishesCollection, orderBy('createdAt', 'desc'));

    return onSnapshot(
      q,
      (snapshot) => {
        const firestoreWishes: WishData[] = snapshot.docs
          .map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<WishData, 'id'>)
          }))
          .filter((item) => item.eventTag === EVENT_TAG);

        callback(firestoreWishes.length > 0 ? firestoreWishes : DEFAULT_WISHES);
      },
      (error) => {
        console.error('Firestore wishes listener error:', error?.message || error);
      }
    );
  } catch (error) {
    console.error('Could not setup Firestore wishes listener:', error);
    return () => {};
  }
}

// Fetch all RSVPs directly from Firestore server for admin view
export async function fetchAllRsvps(): Promise<RsvpData[]> {
  try {
    const rsvpCollection = collection(db, 'rsvps');
    const q = query(rsvpCollection, orderBy('createdAt', 'desc'));
    const snapshot = await getDocsFromServer(q);
    return snapshot.docs
      .map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<RsvpData, 'id'>)
      }))
      .filter((item) => item.eventTag === EVENT_TAG);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rsvps');
  }
}

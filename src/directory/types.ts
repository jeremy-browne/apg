export const labels = {
  DAME: "Designated Aviation Medical Examiner",
  DAME2: "Delegated DAME2 Medical Examiner",
  FOREIGN: "Approved for overseas licensing authorities",
  DAO: "Designated Aviation Ophthalmologist",
  CO: "Credentialed optometrist",
  FALANT: "Farnsworth Lantern testing",
  OPTEC: "Optec 900 testing",
  ADDICTION: "Addiction medicine specialist",
  OCCUPATIONAL: "Occupational physician",
  PSYCHIATRY: "Psychiatrist",
  UROLOGY: "Urologist",
  CARDIO: "Aviation cardiologist",
  CAAC: "CASA-approved aviation consultant",
  AOCVA: "Australian operational colour vision assessment",
  CAD: "CAD testing",
};
export type Category = keyof typeof labels;
export interface Practice {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postcode: string;
  lat: number | null;
  lng: number | null;
  phone?: string;
  website?: string;
  booking?: string;
  examiners: { name: string; casaId?: string; displayName?: string; categories: Category[] }[];
  categories: Category[];
  sponsored?: boolean;
  description?: string;
  logo?: string;
  rating?: number;
  reviewCount?: number;
  prices?: {
    service: string;
    amount: number;
    currency: string;
    date: string;
    source: "pilot" | "practice";
  }[];
}

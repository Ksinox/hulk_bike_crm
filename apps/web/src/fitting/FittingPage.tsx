import { lazy, Suspense } from "react";
import { SectionLoader } from "@/components/SectionLoader";
import { useMe } from "@/lib/api/auth";

const Fitting = lazy(() => import("./Fitting"));

export function FittingPage() {
  const { data: me } = useMe();
  if (!me) return null;
  return (
    <Suspense fallback={<SectionLoader label="Открываем примерку" />}>
      <Fitting key={me.id} user={me.id} />
    </Suspense>
  );
}

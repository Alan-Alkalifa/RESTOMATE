import { connection } from "next/server";
import { Suspense } from "react";
import { VenueLoading } from "../../../venue/_components/states";
import { EditorPage } from "../../_components/editor-page";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ category?: string }>;
};

async function New({ params, searchParams }: Props) {
  const [{ slug }, { category }] = await Promise.all([params, searchParams]);
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  return <EditorPage slug={slug} itemId={null} categoryId={category} />;
}

export default function NewItemPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <New {...props} />
    </Suspense>
  );
}

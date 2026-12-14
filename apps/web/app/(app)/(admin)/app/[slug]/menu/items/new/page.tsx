import { Suspense } from "react";
import { VenueLoading } from "../../../venue/_components/states";
import { EditorPage } from "../../_components/editor-page";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ category?: string }>;
};

async function New({ params, searchParams }: Props) {
  const [{ slug }, { category }] = await Promise.all([params, searchParams]);
  return <EditorPage slug={slug} itemId={null} categoryId={category} />;
}

export default function NewItemPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <New {...props} />
    </Suspense>
  );
}

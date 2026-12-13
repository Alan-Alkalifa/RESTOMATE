import { Suspense } from "react";
import { VenueLoading } from "../../../venue/_components/states";
import { EditorPage } from "../../_components/editor-page";

type Props = { params: Promise<{ slug: string; itemId: string }> };

async function Edit({ params }: Props) {
  const { slug, itemId } = await params;
  return <EditorPage slug={slug} itemId={itemId} />;
}

export default function EditItemPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Edit {...props} />
    </Suspense>
  );
}

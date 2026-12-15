import { PageHeader } from "@/components/ui";
import { ImportFlow } from "@/components/import/import-flow";

export default function ImportPage() {
  return (
    <>
      <PageHeader
        title="Import statement"
        description="Your PDF is read in this browser. It and its password are never uploaded or stored."
      />
      <ImportFlow />
    </>
  );
}

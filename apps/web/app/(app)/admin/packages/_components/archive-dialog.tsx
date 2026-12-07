"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { archivePackage } from "@/lib/actions/platform/packages/actions";

/**
 * Archive, after a confirmation that says what happens (restaurants keep the plan) and that it can't
 * be undone here. The default plan can't be archived: the control is disabled and says why.
 */
export function ArchiveButton({
  packageId,
  name,
  isDefault,
  size = "sm",
  onDone,
}: {
  packageId: string;
  name: string;
  isDefault: boolean;
  size?: "sm" | "md";
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function close() {
    if (pending) return;
    setOpen(false);
    setError(null);
  }

  function archive() {
    if (pending) return;
    setError(null);
    start(async () => {
      try {
        const result = await archivePackage({ packageId });
        if (result.ok) {
          setOpen(false);
          if (onDone) onDone();
          else router.refresh();
        } else {
          setError(result.error.fieldErrors?.form?.[0] ?? `error.${result.error.code}`);
        }
      } catch {
        setError("error.unavailable");
      }
    });
  }

  return (
    <>
      <Button
        variant="outline"
        size={size}
        disabled={isDefault}
        aria-describedby={isDefault ? `archive-blocked-${packageId}` : undefined}
        onClick={() => setOpen(true)}
      >
        {t("platform.packages.archive")}
      </Button>
      {isDefault ? (
        <span id={`archive-blocked-${packageId}`} className="sr-only">
          {t("platform.package.archive.blocked")}
        </span>
      ) : null}
      <Modal
        open={open}
        onClose={close}
        closeLabel={t("common.close")}
        title={t("platform.package.archive.title", { name })}
        description={t("platform.package.archive.description")}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={pending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={archive} loading={pending}>
              {t("platform.package.archive.confirm")}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
            {t(error)}
          </p>
        ) : null}
      </Modal>
    </>
  );
}

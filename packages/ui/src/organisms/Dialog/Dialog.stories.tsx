import preview from '#.storybook/preview';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
import { Button } from '../../atoms/Button/Button.tsx';
import { Sheet } from '../Sheet/Sheet.tsx';
import { Dialog } from './Dialog.tsx';
import type { DialogTone } from './Dialog.tsx';
import { storyT } from '../../storybook/storyT.ts';

type Preset = 'restart' | 'clear' | 'remove' | 'revoke';

interface PresetSpec {
  title: string;
  body?: string;
  ok: string;
  tone: DialogTone;
}

interface DialogCellProps {
  preset?: Preset;
  name?: string;
  ok?: string;
  opened?: boolean;
  withOpener?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
  onSheetClose?: () => void;
}

const stage: CSSProperties = { position: 'absolute', inset: 0, contain: 'layout' };

function usePresets(name = 'Orc Berserker'): Record<Preset, PresetSpec> {
  const { t } = useTranslation('Dialog');
  return {
    restart: {
      title: t('restartTitle'),
      ok: t('restart'),
      tone: 'ink',
    },
    clear: {
      title: t('clearTitle'),
      ok: t('clear'),
      tone: 'danger',
    },
    remove: {
      title: t('removeTitle', { name }),
      ok: t('remove'),
      tone: 'danger',
    },
    revoke: {
      title: t('revokeTitle'),
      body: t('revokeBody'),
      ok: t('revoke'),
      tone: 'danger',
    },
  };
}

function DialogCell({
  preset = 'clear',
  name,
  ok,
  opened: initiallyOpened = true,
  withOpener = false,
  onConfirm,
  onCancel,
}: DialogCellProps) {
  const spec = usePresets(name)[preset];
  const [opened, setOpened] = useState(initiallyOpened);
  return (
    <div style={stage}>
      {withOpener ? (
        <div style={{ padding: 'calc(var(--cp-layout-status-bar) + 12px) 12px 12px' }}>
          <Button variant="secondary" size="S" onClick={() => setOpened(true)}>
            Clear combat
          </Button>
        </div>
      ) : null}
      <Dialog
        opened={opened}
        title={spec.title}
        body={spec.body}
        confirmLabel={ok ?? spec.ok}
        tone={spec.tone}
        onConfirm={() => {
          setOpened(false);
          onConfirm?.();
        }}
        onCancel={() => {
          setOpened(false);
          onCancel?.();
        }}
      />
    </div>
  );
}

function OverSheetCell({
  opened: initiallyOpened = false,
  onConfirm,
  onCancel,
  onSheetClose,
}: DialogCellProps) {
  const spec = usePresets().clear;
  const [sheetOpened, setSheetOpened] = useState(true);
  const [dialogOpened, setDialogOpened] = useState(initiallyOpened);
  return (
    <div style={stage}>
      <Sheet
        opened={sheetOpened}
        title="Clear combat"
        onClose={() => {
          setSheetOpened(false);
          onSheetClose?.();
        }}
        actions={
          <Button variant="danger" size="M" fullWidth onClick={() => setDialogOpened(true)}>
            {spec.ok}
          </Button>
        }
      >
        <p style={{ margin: 0 }}>{spec.title}</p>
      </Sheet>
      <Dialog
        opened={dialogOpened}
        title={spec.title}
        body={spec.body}
        confirmLabel={spec.ok}
        tone={spec.tone}
        onConfirm={() => {
          setDialogOpened(false);
          onConfirm?.();
        }}
        onCancel={() => {
          setDialogOpened(false);
          onCancel?.();
        }}
      />
    </div>
  );
}

const meta = preview.meta({
  title: 'Organisms/Dialog',
  component: DialogCell,
  parameters: { phoneFrame: { overlay: true } },
  args: { preset: 'clear', onConfirm: fn(), onCancel: fn(), onSheetClose: fn() },
});

export const Default = meta.story({
  tags: ['visual'],
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    const dialog = canvas.getByRole('alertdialog', { name: t('clearTitle') });
    await expect(dialog).not.toHaveAttribute('aria-describedby');
    const clear = canvas.getByRole('button', { name: t('clear') });
    const cancel = canvas.getByRole('button', { name: t('cancel') });
    await expect(clear.compareDocumentPosition(cancel)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await expect(clear.getBoundingClientRect().bottom).toBeLessThan(
      cancel.getBoundingClientRect().top,
    );
    await waitFor(() => expect(cancel).toHaveFocus());
  },
});

export const Restart = meta.story({
  args: { preset: 'restart' },
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await expect(canvas.getByRole('alertdialog', { name: t('restartTitle') })).toBeVisible();
    await expect(canvas.getByRole('button', { name: t('restart') })).toBeVisible();
  },
});

export const LinkChange = meta.story({
  tags: ['visual'],
  args: { preset: 'revoke' },
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    const dialog = canvas.getByRole('alertdialog', { name: t('revokeTitle') });
    await expect(dialog).toHaveAccessibleDescription(t('revokeBody'));
  },
});

export const LongTitle = meta.story({
  tags: ['visual'],
  args: { preset: 'remove', name: 'Brother Tomas of the Silver Lantern Order' },
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    const cancel = canvas.getByRole('button', { name: t('cancel') });
    const remove = canvas.getByRole('button', { name: t('remove') });
    await expect(cancel.getBoundingClientRect().width).toBe(remove.getBoundingClientRect().width);
  },
});

export const OverASheet = meta.story({
  args: { opened: true },
  render: (args) => <OverSheetCell {...args} />,
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await expect(await canvas.findByRole('alertdialog', { name: t('clearTitle') })).toBeVisible();
    await expect(canvas.getByRole('dialog', { name: 'Clear combat' })).toBeInTheDocument();
  },
});

export const CancelCallsOnCancel = meta.story({
  tags: ['!dev'],
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await userEvent.click(canvas.getByRole('button', { name: t('cancel') }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await expect(args.onConfirm).not.toHaveBeenCalled();
    await expect(canvas.queryByRole('alertdialog')).toBeNull();
  },
});

export const EscapeCancels = meta.story({
  tags: ['!dev'],
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await waitFor(() => expect(canvas.getByRole('button', { name: t('cancel') })).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
});

export const ScrimTapCancels = meta.story({
  tags: ['!dev'],
  play: async ({ args, canvasElement }) => {
    const scrim = canvasElement.querySelector<HTMLElement>('[data-scrim]');
    await expect(scrim).not.toBeNull();
    if (scrim) await userEvent.click(scrim);
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
});

export const ConfirmCallsOnConfirm = meta.story({
  tags: ['!dev'],
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await userEvent.click(canvas.getByRole('button', { name: t('clear') }));
    await expect(args.onConfirm).toHaveBeenCalledOnce();
    await expect(args.onCancel).not.toHaveBeenCalled();
  },
});

export const FocusStaysInside = meta.story({
  tags: ['!dev'],
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    const cancel = canvas.getByRole('button', { name: t('cancel') });
    const clear = canvas.getByRole('button', { name: t('clear') });
    await waitFor(() => expect(cancel).toHaveFocus());
    await userEvent.tab();
    await expect(clear).toHaveFocus();
    await userEvent.tab();
    await expect(cancel).toHaveFocus();
    await userEvent.tab({ shift: true });
    await expect(clear).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onConfirm).toHaveBeenCalledOnce();
    await expect(args.onCancel).not.toHaveBeenCalled();
  },
});

export const FocusReturnsToOpener = meta.story({
  tags: ['!dev'],
  args: { opened: false, withOpener: true },
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await expect(canvas.queryByRole('alertdialog')).toBeNull();
    const opener = canvas.getByRole('button', { name: 'Clear combat' });
    await userEvent.click(opener);
    await canvas.findByRole('alertdialog', { name: t('clearTitle') });
    await waitFor(() => expect(canvas.getByRole('button', { name: t('cancel') })).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await waitFor(() => expect(opener).toHaveFocus());
  },
});

export const TapTextThenEscapeCancels = meta.story({
  tags: ['!dev'],
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    const dialog = canvas.getByRole('alertdialog', { name: t('clearTitle') });
    await waitFor(() => expect(canvas.getByRole('button', { name: t('cancel') })).toHaveFocus());
    await userEvent.click(canvas.getByRole('heading', { name: t('clearTitle') }));
    await expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.tab();
    await expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.click(canvas.getByRole('heading', { name: t('clearTitle') }));
    await userEvent.keyboard('{Escape}');
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
});

export const EscapeOverSheetClosesDialog = meta.story({
  tags: ['!dev'],
  render: (args) => <OverSheetCell {...args} />,
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'Dialog');
    await userEvent.click(canvas.getByRole('button', { name: t('clear') }));
    const cancel = await canvas.findByRole('button', { name: t('cancel') });
    await waitFor(() => expect(cancel).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await expect(args.onSheetClose).not.toHaveBeenCalled();
    await expect(canvas.queryByRole('alertdialog')).toBeNull();
    await expect(canvas.getByRole('dialog', { name: 'Clear combat' })).toBeVisible();
  },
});

export const ScrollLockedWhileOpen = meta.story({
  tags: ['!dev'],
  args: { opened: false, withOpener: true },
  play: async ({ canvas, canvasElement, globals }) => {
    const t = storyT(globals, 'Dialog');
    const before = document.body.style.overflow;
    await userEvent.click(canvas.getByRole('button', { name: 'Clear combat' }));
    await canvas.findByRole('alertdialog');
    await expect(getComputedStyle(document.body).overflow).toBe('hidden');
    await expect(document.body).toHaveAttribute('data-scroll-locked');
    const wheel = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    canvasElement.dispatchEvent(wheel);
    await expect(wheel.defaultPrevented).toBe(true);
    await userEvent.click(canvas.getByRole('button', { name: t('cancel') }));
    await expect(document.body.style.overflow).toBe(before);
  },
});

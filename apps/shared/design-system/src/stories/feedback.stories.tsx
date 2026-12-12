import type { Meta, StoryObj } from "@storybook/react-vite";
import { ActionStack, Alert, Badge, Button, EmptyState, ErrorState, LoadingState, Pagination, Progress, Skeleton, StatusBadge, Toast, ToastProvider, useToast } from "@fxp/design-system";

const meta = {
  title: "Feedback",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Alerts: Story = {
  name: "Alert",
  render: () => (
    <div className="story-stack">
      <Alert tone="neutral" title="Editing your profile">Changes are saved when you click Update.</Alert>
      <Alert tone="info" title="Only certain file types are allowed">PDF, PNG, JPG or WebP up to 10 MB.</Alert>
      <Alert tone="success" title="Receipt received">Staff will review it shortly.</Alert>
      <Alert tone="warning" title="This file might be too large">Large files can take longer or fail.</Alert>
      <Alert tone="error" title="Upload failed">Try again, or use a smaller image.</Alert>
    </div>
  ),
};

export const ActionNotice: Story = {
  name: "Action stack (notice under its button)",
  render: () => (
    <ActionStack notice={<Alert tone="success">3 players added, 2 refreshed.</Alert>}>
      <Button type="button" icon="check">Confirm import</Button>
    </ActionStack>
  ),
};

export const Badges: Story = {
  name: "Badge and status",
  render: () => (
    <div className="story-stack">
      <div className="story-row"><Badge>Active</Badge><Badge muted>Archived</Badge></div>
      <div className="story-row">
        <StatusBadge tone="neutral">Draft</StatusBadge>
        <StatusBadge tone="info">In review</StatusBadge>
        <StatusBadge tone="success" icon="check-circle">Approved</StatusBadge>
        <StatusBadge tone="warning">Awaiting payment</StatusBadge>
        <StatusBadge tone="danger" icon="x-circle">Rejected</StatusBadge>
      </div>
    </div>
  ),
};

export const States: Story = {
  name: "Empty, loading and error",
  render: () => (
    <div className="story-stack">
      <EmptyState>No players match these filters.</EmptyState>
      <LoadingState />
      <ErrorState>Players could not be loaded. Try again.</ErrorState>
    </div>
  ),
};

// Issue #536: Skeleton placeholders, each fitted to the section it stands in for.
export const Skeletons: Story = {
  name: "Skeleton",
  render: () => (
    <div className="story-stack">
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Skeleton variant="circle" size={40} />
        <Skeleton variant="line" lines={2} width={220} />
      </div>
      <Skeleton variant="block" height={120} />
      <Skeleton variant="table-rows" rows={4} columns={5} label="Loading players" />
    </div>
  ),
};

export const ProgressBars: Story = {
  name: "Progress",
  render: () => (
    <div className="story-stack">
      <Progress value={25} label="Profile 25% complete" />
      <Progress value={75} label="Documents 75% complete" />
      <Progress value={100} label="Onboarding complete" />
    </div>
  ),
};

export const PaginationStory: Story = {
  name: "Pagination",
  render: () => <Pagination page={3} pages={12} onPageChange={() => undefined} />,
};

export const Toasts: Story = {
  name: "Toast",
  render: () => (
    <div className="story-stack" style={{ justifyItems: "start", alignItems: "flex-start" }}>
      <Toast>Done</Toast>
      <Toast tone="error">Something Wrong</Toast>
      <Toast tone="info">Your video is ready for review</Toast>
      <Toast size="sm">Done</Toast>
      <Toast size="sm" tone="error">Something Wrong</Toast>
    </div>
  ),
};

function ToastButtons() {
  const { toast } = useToast();
  return (
    <div className="story-row">
      <Button type="button" onClick={() => toast("CV link copied")}>Show a toast</Button>
      <Button type="button" variant="secondary" onClick={() => toast("Profile copied", { size: "sm" })}>Show a small toast</Button>
      <Button type="button" variant="secondary" onClick={() => toast("Could not copy", { tone: "error" })}>Show an error toast</Button>
    </div>
  );
}

export const ToastHost: Story = {
  name: "Toast provider",
  render: () => <ToastProvider><ToastButtons /></ToastProvider>,
};

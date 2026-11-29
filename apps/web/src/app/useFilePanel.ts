import type { FileDialogRequest } from '../components/files/types.js';
import { useRef, useState } from 'react';
import { RIGHT_PANEL_RAIL_WIDTH } from '../components/WorkspaceChrome.js';
import { type FileManagerHandle } from '../components/files/index.js';

export function useFilePanel() {
  const [fileDialog, setFileDialog] = useState<FileDialogRequest>();
  // Seeded to the rail width (not 0) so the right panel mounts on first render and can report
  // its real width via onWidthChange — a 0 seed would never let it mount in the first place.
  const [rightPanelWidth, setRightPanelWidth] = useState(RIGHT_PANEL_RAIL_WIDTH);
  const fileManagerRef = useRef<FileManagerHandle>(null);

  return { fileDialog, setFileDialog, rightPanelWidth, setRightPanelWidth, fileManagerRef };
}

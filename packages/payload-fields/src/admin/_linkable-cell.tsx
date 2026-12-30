import type { DefaultCellComponentProps } from "payload";

import { DefaultCell, RenderDefaultCell } from "@payloadcms/ui";

/**
 * A cell with a ready text. In the linked column Payload's own component decides what a click does: a page opens the
 * document, a list in a drawer chooses the row, a join table opens the document in a drawer.
 */
export const LinkableCell = (props: DefaultCellComponentProps & { cellData: string }) => props.link
  // Payload gives a cell of the config no index, and only the first visible column has a link.
  ? <RenderDefaultCell clientProps={props} columnIndex={props.columnIndex ?? 0} isLinkedColumn />
  : <DefaultCell {...props} />;

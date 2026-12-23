# Tone UI

[Upstream source](https://github.com/realchendahuang/tonenote/tree/ab53e32b0b7f7c818d05b0ff52fe83e9e0833479/registry/systems/brands/tone) · [MIT](./LICENSE)

Components use the v1.0.0 GitHub revision above. The unmodified token sheet is styles/tone-tokens.css from the [live v1.1.0 registry](https://tonenote.chendahuang.com/r/tone/base.json). The [published CSS](https://tonenote.chendahuang.com/packs/tone/tone.css) and live previews agree on its glass treatment. FORGE adapters live in app/components/ui. The MiSans preset uses local asset URLs. WOFF2 files and font licenses live in public/fonts/tone.

- @luzixu/mi-sans@0.1.2
- @fontsource-variable/instrument-sans@5.3.1
- inter-ui@4.1.1
- @fontsource/ibm-plex-mono@5.3.2

Local integration changes in the shared runtime: motion preference subscriptions use React.useSyncExternalStore, icon types describe the SVG props, and scrub gestures publish their initial style through state and update callback refs after commit. The control modules retain their upstream implementation.

The form controls use FORGE’s LazyMotion host. Presence changes run before paint and the last visible error text stays in React state while the field closes.

Select and Combobox retain FORGE field descriptions, option identifiers and focus return. Popups attach to the current accessible overlay or native dialog and use FORGE’s shared z-index values. The virtualized list keeps the upstream opt-out for the non-memoizable TanStack hook. The selection controls and sheet use LazyMotion where the host provides it.

Date and time pickers retain local-time bounds, native form validation and FORGE keyboard editing. Uploads use the actual file field for both picker and drop operations. Files stay local until submission. The dropzone does not render uploaded documents as previews.

FORGE composes ToneDialogHeader, ToneDialogBody, ToneDialogFooter and ToneDialogAction inside its existing AccessibleOverlay. The header and footer use semantic elements. The portal, keyboard stack, print lifecycle, busy states and draft handling stay under one owner. Mobile task sheets retain their existing drag and focus behavior.

Tooltips use the trigger ref as their portal anchor so surrounding flex and grid layouts keep the original button as a direct child. The visible popup has an explicit tooltip role and description ID. The topmost tooltip consumes Escape before its parent dialog.

TonePopover accepts an explicit initial focus target and a positioning anchor. The jump panel aligns with the entire pagination bar so it can clear a wrapped item count. Interview selection and qualification actions use scoped portal styles.

ToneDropdownMenu renders the same desktop and mobile actions from FORGE’s menu slots. ToneDropdownAction is extracted from the desktop and mobile item renderers. It preserves action IDs and native disabled semantics. Menus release focus before opening other dialogs. An exiting popup is inert to keep focus in the next dialog.

The card in ui/toaster.tsx is the message-only part of ToneToastRow. FORGE supplies the measured top-center stack, timers, live region, focus and swipe lifecycle. Long notices wrap inside the card.

On 2026-12-15 the upstream version moved from the v12 design label to the v1.0.0 public release. The UI folder and glass module were unchanged upstream. glass.tsx includes the upstream ToneGlassPill and its surface, optics and glint dependencies. The pill forwards the existing native button host option of ToneGlass to keep one keyboard target.

The assessment drawer uses ToneTabs, ToneTabPanel, and the component portion of TonePageTransition from ab53e32. Motion uses LazyMotion with domMax for shared layout. The tab scrubber reads its callback ref after commit. The enter transition uses AnimatePresence initial={false} to avoid reading a render ref, and the application unmounts inactive assessment data immediately.

The overview uses the upstream Card and Skeleton modules and the KPI card from ab53e32 with LazyMotion. The label accepts a heading with a wrap opportunity, the comparison slot accepts status, detail and native progress, and the value exposes a stable data slot. The app supplies the existing MotionLink only when the current user can follow the metric. No time series is synthesized.

PageHeader is the server-compatible TonePageHeader from the shells module at ab53e32. The semantic header and optional heading/action classes preserve existing page landmarks and route styling. The leading slot supports the dated greeting. The application keeps page actions intact on wrap and delegates title size and line height to the upstream display heading.

Breadcrumb exports its separator and accepts either the original item data with an optional Link component, or composed route children. The latter keeps deep links, account scope and localized labels in the screen that owns them. No persistent font setting is stored. The application root uses Tone size 13, while the assessment page retains its reading sizes.

SegmentedControl comes from ab53e32. It uses LazyMotion and commits the bloom callback after render. Optional tab semantics retain the mobile workspace keyboard contract. Scrollable tracks use native horizontal scrolling in place of drag selection. Full-width tracks have fixed column widths so the hidden measuring label is unnecessary.

The original tabs module exposes ToneTabHighlight, ToneTabScrubber and useToneTabScrub for the native link and button hosts used by FORGE. ToneTabs also uses these exports. LayoutGroup, pill glass, specular highlight, selection feedback, shared spring, drag threshold and release timing come from the same module. The host keeps its own routing, keyboard, scroll and panel lifecycle.

The table module comes unmodified from ab53e32. DataTable uses its wrapper, table, caption, header, rows, header cells, body and cells. FORGE keeps the caption above the table, the application body type scale, column alignment, table labels and the mobile card layout. Page-specific controls still own their business actions.

Pagination uses the page range, ellipsis, active and hovered pill, number transition and arrow buttons from ab53e32 with LazyMotion. FORGE supplies the native GET attributes, localized labels, keyboard toolbar and page-jump form. Visible first and last numbers avoid duplicate arrow controls. The page counter uses the native numeral for server rendering and the number-flow support check before starting the rolling transition. Cursor-backed lists use the same arrows without inventing a page count.

ToneAppShell uses the application frame, skip link, sticky rail, brand and footer slots and workspace of shells.tsx from ab53e32. The scroll-aware header in glass.tsx is extracted unchanged. FORGE supplies the named navigation, compact drawer and business page. The page owns its main landmark and stays mounted while the sidebar changes. The mobile application and public routes retain their separate layouts.

ToneSidebarNav uses the single-level groups, shared active and hover spring, icon and badge slots and compact tooltips from ab53e32 with LazyMotion. The application supplies permission-filtered native links, group headings and the navigation landmark. Revealing a selected link scrolls the directory independently. The HR log entry keeps its existing permission and preview behavior.

The application header and sidebar use ToneAvatar from ab53e32, including compact initials and the light/dark palette based on the same display name.

Display preferences use the upstream density toggle unchanged from ab53e32 with TonePopover, ToneSwitch and ToneSegmentedControl. The toolbar keeps authorized destinations and the application sets preferences on the document root so overlays inherit the same settings.

The action panel uses the unmodified ToneListCell from ab53e32. FORGE supplies the assigned inbox link, the deadline in Shanghai time and wrapping for long task titles.

The mobile shell uses ToneBottomTabBar and the four edge-blur slices from mobile.tsx at ab53e32. Native route links carry aria-current. Keyboard movement and the existing drag gesture use the same links. Tone’s shared pill scrubber commits the route on release. The numeric badge slot is omitted.

The mobile header is taken unchanged from mobile.tsx at ab53e32. FORGE uses a symmetric grid for the two sides, ToneGlassPill and TonePopover in the title slot, and the application drawer for the authorized links.

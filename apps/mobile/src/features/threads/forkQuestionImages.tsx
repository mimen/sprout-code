import { classifyMarkdownImageSource } from "@t3tools/client-runtime/markdown-images";
import type { AssetResource, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useState } from "react";

import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";
import type { FilePreviewItem } from "../../components/ui/FilePreviewModal.types";
import { normalizeNativeMarkdownUrl } from "../../lib/markdownLinks";
import { markdownImageSources } from "../../lib/markdownImageSources";
import { resolveMarkdownMediaPreview } from "../../lib/markdownMedia";
import type { MarkdownImageRenderer } from "../../native/SelectableMarkdownText.types";
import {
  ThreadMarkdownImage,
  ThreadMarkdownImageUnavailable,
  ThreadMarkdownImageView,
} from "./ThreadMarkdownImage";

interface Place {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot: string | null;
}

/** The picture a piece of question text shows, loaded the way a picture in chat is. */
export function questionPicture(markdown: string, place: Place): FilePreviewItem | null {
  const [href] = markdownImageSources(markdown);
  const media =
    href === undefined ? null : resolveMarkdownMediaPreview(href, { ...place, imageEmbed: true });
  return media?.kind === "image" ? media.source : null;
}

/** Draws the pictures in question text as chat does, and opens them in chat's viewer. */
export function useQuestionImages(place: Place) {
  const [opened, setOpened] = useState<FilePreviewSource | null>(null);
  const renderImage: MarkdownImageRenderer = ({ href, alt }) => {
    const source = classifyMarkdownImageSource(href, place.workspaceRoot);
    const media = resolveMarkdownMediaPreview(href, { ...place, imageEmbed: true });
    if (source._tag === "Direct")
      return (
        <ThreadMarkdownImageView
          uri={normalizeNativeMarkdownUrl(source.uri)}
          sourceKey={source.uri}
          unavailable={false}
          alt={alt}
          actionsSource={media?.source.actionsSource}
          onPressPreview={setOpened}
        />
      );
    const resource: AssetResource | undefined =
      media?.kind === "image" && "resource" in media.source ? media.source.resource : undefined;
    if (media?.kind !== "image" || resource?._tag !== "media-file")
      return <ThreadMarkdownImageUnavailable alt={alt} />;
    return (
      <ThreadMarkdownImage
        environmentId={place.environmentId}
        resource={resource}
        alt={alt}
        srcFragment={media.source.srcFragment}
        actionsSource={media.source.actionsSource}
        onPressPreview={setOpened}
      />
    );
  };
  return {
    renderImage,
    open: setOpened,
    viewer: <FilePreviewModal source={opened} onRequestClose={() => setOpened(null)} />,
  };
}

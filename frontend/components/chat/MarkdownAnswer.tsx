"use client";

import { memo, useMemo, type ComponentType } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { GalleryImage } from "@/lib/sidePanel";
import { REPLY_SIZE } from "./constants";
import rehypeBoldHeadings, { apart } from "./rehypeBoldHeadings";
import rehypeStream from "./rehypeStream";
import rehypeTableImages from "./rehypeTableImages";
import rehypeUrduLines, { mostlyUrdu } from "./rehypeUrduLines";
import ViewImageButton from "./ViewImageButton";

// Plain words were 350 of the font file, which the owner found too thin; now they
// have 420, and bold words 700. Headings keep their own weight.
const answerStyles = `min-w-0 space-y-3 font-sans ${REPLY_SIZE} leading-[1.65] text-text [overflow-wrap:anywhere]
      max-lg:space-y-[15px] max-lg:leading-[1.5]
      [font-variation-settings:'wght'_420] [&_:is(h1,h2,h3,h4,h5,h6,strong,td:first-child)]:[font-variation-settings:normal]
      [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold [&_:is(h1,h2,h3,h4,h5,h6)]:leading-snug
      [&>:is(h1,h2,h3,h4,h5,h6):not(:first-child)]:mt-5
      [&_h1]:text-[20px] [&_h2]:text-[18px] [&_h3]:text-[16px] [&_:is(h4,h5,h6)]:text-[15px]
      [&_hr]:my-5 [&_hr]:border-card-line
      [&_strong]:font-bold [&_:is(h1,h2,h3,h4,h5,h6)_strong]:font-semibold [&_a]:text-link [&_a:hover]:underline
      [&_:is(ul,ol)]:space-y-3 [&_li_:is(ul,ol)]:mt-2 [&_li_:is(ul,ol)]:space-y-2 [&_li>p+p]:mt-2
      [&_li]:relative [&_li]:pl-5
      [&_ul>li]:before:absolute [&_ul>li]:before:left-[5px] [&_ul>li]:before:top-[calc(0.5lh-2.5px)]
      [&_ul>li]:before:size-[5px] [&_ul>li]:before:rounded-full [&_ul>li]:before:bg-text-secondary
      [&_ul>li]:before:content-['']
      [&_ol>li]:pl-7 [&_ol>li]:before:absolute [&_ol>li]:before:left-0
      [&_ol>li]:before:tabular-nums [&_ol>li]:before:text-text-secondary
      [&_ol>li]:before:content-[counter(list-item)_'.']
      [&_li:has(>input)]:before:hidden
      [&_blockquote]:border-l-2 [&_blockquote]:border-input-line [&_blockquote]:pl-3.5 [&_blockquote]:text-text-secondary
      [&_code]:rounded-md [&_code]:bg-card-icon-bg [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px]
      [&_pre]:overflow-x-auto [&_pre]:rounded-[14px] [&_pre]:border [&_pre]:border-card-line [&_pre]:bg-card [&_pre]:p-4
      [&_pre_code]:bg-transparent [&_pre_code]:p-0
      [&_table]:w-full [&_table]:border-collapse [&_table]:text-[13.5px] [&_table]:leading-[1.45] [&_table]:tabular-nums
      [&_table]:[overflow-wrap:normal]
      [&_thead]:bg-card-strip [&_thead]:text-[12px] [&_thead]:text-text-secondary
      [&_th]:text-left [&_th]:font-normal [&_th]:whitespace-nowrap
      [&_:is(th,td)]:px-[18px] [&_th]:py-[9px] [&_td]:py-[11px] [&_:is(th,td)]:align-top [&_tr:has(button)>td]:align-middle
      [&_tbody_tr]:border-t [&_tbody_tr]:border-row-line [&_td:first-child]:font-medium
      [&_td]:[overflow-wrap:break-word] [&_td_a]:[overflow-wrap:anywhere]`;

/**
 * The text replies of dYna Business: paragraphs 16 px apart, the lines of a list 9 px,
 * and 26 px above a heading, so an answer with several parts is read at a glance.
 * A line that is only bold is a small heading. Sizes and weights stay the ones above.
 */
const businessStyles = `[&>*+*]:mt-4! [&_:is(ul,ol)>li]:mb-0! [&_:is(ul,ol)>li+li]:mt-[9px]! [&_li_:is(ul,ol)]:mt-[9px]!
      [&>*+:is(h1,h2,h3,h4,h5,h6,[data-heading])]:mt-[26px]! [&>:is(h1,h2,h3,h4,h5,h6)]:text-[16px]! [&>:is(h1,h2,h3,h4,h5,h6)]:font-bold!
      [&>:is(h1,h2,h3,h4,h5,h6,[data-heading])+*]:mt-2.5! [&>:is(h1,h2,h3,h4,h5,h6,[data-heading])]:mb-0!`;

/** A cell of images in a table of the reply (rehypeTableImages). */
function TableImage({ images, index, count }: { images: string; index: number | string; count: number | string }) {
  const gallery = useMemo(
    () => ({ key: images, group: null, images: JSON.parse(images) as GalleryImage[] }),
    [images],
  );
  return <ViewImageButton gallery={gallery} index={Number(index)} count={Number(count)} />;
}

const imageButton = { "view-image": TableImage as ComponentType<never> } as Components;

/** An Urdu file reads from the right, also its lists. */
const fromRight = `[&_li]:pl-0! [&_li]:pr-5 [&_ol>li]:pr-7 [&_ul>li]:before:left-auto [&_ul>li]:before:right-[5px]
      [&_ol>li]:before:left-auto [&_ol>li]:before:right-0 [&_th]:text-right
      [&_blockquote]:border-l-0 [&_blockquote]:border-r-2 [&_blockquote]:pl-0 [&_blockquote]:pr-3.5 leading-[2.1]`;
/** The same for one Urdu line in a reply: its bullet or number moves to the right. */
const urduLines = `[&_[dir=rtl]]:text-right [&_[dir=ltr]]:text-left [&_li[dir=rtl]]:pl-0! [&_li[dir=rtl]]:pr-5 [&_ol>li[dir=rtl]]:pr-7
      [&_ul>li[dir=rtl]]:before:left-auto [&_ul>li[dir=rtl]]:before:right-[5px]
      [&_ol>li[dir=rtl]]:before:left-auto [&_ol>li[dir=rtl]]:before:right-0 [&_[dir=rtl]_code]:[unicode-bidi:isolate]`;
import AnswerImage, { AnswerImages, imagesOf } from "./AnswerImage";

const webOnly = (url: string) => (/^https?:\/\//i.test(url) ? url : "");

/**
 * A formatted reply. `stream` writes it softly, a few words at a time. `file`
 * shows a saved Markdown file: only web links, and no image loads by itself.
 * `business` is the layout of the text replies in dYna Business.
 */
function MarkdownAnswer({ content, stream = false, file = false, business = false }: { content: string; stream?: boolean; file?: boolean; business?: boolean }) {
  const right = file && mostlyUrdu(content);
  const images = useMemo(() => (file ? [] : imagesOf(content)), [content, file]);
  return (
    <AnswerImages.Provider value={images}>
    <div dir={right ? "rtl" : undefined} className={`${answerStyles} ${business ? businessStyles : ""} ${right ? fromRight : ""} ${file ? "[&_:is(p,li,h1,h2,h3,h4,h5,h6,td,th)]:[unicode-bidi:plaintext]" : urduLines}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={file ? [rehypeTableImages] : [rehypeTableImages, rehypeUrduLines, ...(business ? [rehypeBoldHeadings] : []), ...(stream ? [rehypeStream] : [])]}
        {...(file ? { urlTransform: webOnly } : {})}
        components={{
          ...imageButton,
          ...(file ? {
            img: ({ src, alt }) =>
              typeof src === "string" && src !== "" ? (
                <a href={src} target="_blank" rel="noopener noreferrer" className="ui-focus rounded-sm">{alt || src}</a>
              ) : <>{alt}</>,
          } satisfies Components : {
            img: ({ src, alt }) => (typeof src === "string" && src !== "" ? <AnswerImage src={src} alt={alt ?? ""} /> : <>{alt}</>),
          } satisfies Components),
          a: ({ href, children }) =>
            file && !href ? <>{children}</> : (
              <a href={href} target="_blank" rel="noopener noreferrer" className="ui-focus rounded-sm">
                {children}
              </a>
            ),
          table: ({ children }) => (
            <div className="chat-scrollbar max-w-full overflow-x-auto rounded-[14px] border border-card-line bg-card">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {business ? apart(content) : content}
      </ReactMarkdown>
    </div>
    </AnswerImages.Provider>
  );
}

export default memo(MarkdownAnswer);

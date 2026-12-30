import type { ReactNode } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

const Heading = ({ children }: { children?: ReactNode }) => (
  <p className="font-semibold text-gray-900 mt-2 first:mt-0 mb-1">{children}</p>
)

/** What somebody wrote in Markdown, small, as in a card. */
export default function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => <p className="mb-1 last:mb-0">{children}</p>,
        ul: ({ children }) => <ul className="list-disc list-inside mb-1">{children}</ul>,
        ol: ({ children }) => <ol className="list-decimal list-inside mb-1">{children}</ol>,
        li: ({ children }) => <li className="mb-0">{children}</li>,
        h1: Heading,
        h2: Heading,
        h3: Heading,
        h4: Heading,
        blockquote: ({ children }) => <blockquote className="border-l-2 border-gray-300 pl-2 mb-1 text-gray-600">{children}</blockquote>,
        strong: ({ children }) => <strong className="font-semibold text-gray-900">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,
        a: ({ href, children }) => (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-700 hover:text-primary-900 underline"
          >
            {children}
          </a>
        ),
        code: ({ children }) => <code className="bg-gray-200 px-1 py-0.5 rounded text-xs font-mono">{children}</code>,
      }}
    >
      {text}
    </ReactMarkdown>
  )
}

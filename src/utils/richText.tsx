import React from 'react';

// Request messages mark dates and times like **this** so they show in bold
// in the chat. Everything else stays exactly as typed.

/** Chat bubble text with **marked** parts in bold. */
export const renderRichText = (text: string | undefined | null): React.ReactNode => {
    if (!text || !text.includes('**')) return text ?? '';
    // split() with a capture group puts the bold parts at the odd positions.
    return text.split(/\*\*(.+?)\*\*/g).map((part, index) =>
        index % 2 === 1 ? (
            <strong key={index} className="font-bold">
                {part}
            </strong>
        ) : (
            <React.Fragment key={index}>{part}</React.Fragment>
        )
    );
};

/** The same text without the ** marks, for one-line previews. */
export const plainText = (text: string | undefined | null): string => (text ?? '').replace(/\*\*/g, '');
// SPDX-FileCopyrightText: 2023 XWiki CryptPad Team <contact@cryptpad.org> and contributors
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness'
import { BlockNoteEditor, createUserStore, filterSuggestionItems, insertOrUpdateBlockForSlashMenu,  BlockNoteSchema, defaultProps, combineByGroup, createCodeBlockSpec, withPageBreak } from '@blocknote/core';
import { withCollaboration, YjsThreadStore} from '@blocknote/core/yjs';
import { CommentsExtension, DefaultThreadStoreAuth} from "@blocknote/core/comments";
import { BlockNoteView } from '@blocknote/mantine';
import { FormattingToolbar, FormattingToolbarController, SuggestionMenuController, getDefaultReactSlashMenuItems, getFormattingToolbarItems, useBlockNoteEditor as useEditor, useComponentsContext, useDictionary, useSelectedBlocks, createReactBlockSpec, getPageBreakReactSlashMenuItems } from '@blocknote/react';
import { codeBlockOptions, syntaxHighlighter } from '@blocknote/code-block';
import { Alert, Menu } from '@mantine/core';
import * as locales from '@blocknote/core/locales';
import { createReactMathBlockSpec, createReactInlineMathSpec, getMathSlashMenuItems, locales as mathLocales } from '@blocknote/math-block';
import { createReactDiagramBlockSpec, getDiagramSlashMenuItems, locales as diagramLocales } from "@blocknote/diagram-block";
import { ColumnBlock, getMultiColumnSlashMenuItems, multiColumnDropCursor, locales as multiColumnLocales, withMultiColumn } from "@blocknote/xl-multi-column";
import '@blocknote/math-block/style.css';
import '@blocknote/mantine/style.css';


const HideOnImage = ({ children }) => {
    const editor = useEditor();
    const selected = useSelectedBlocks(editor);
    if (selected.some(b => b.type === 'image')) { return null; }
    return children;
};

const CryptDriveFileButton = ({ dictKey, icon, onAction }) => {
    const editor = useEditor();
    const toolbarElements = useComponentsContext();
    const [selectedImg] = useSelectedBlocks(editor);
    const dict = useDictionary();

    if (!toolbarElements || !editor.isEditable || !selectedImg?.props?.url) { return null; }
    const tooltip = dict.formatting_toolbar[dictKey].tooltip;
    const label = tooltip[selectedImg.type];

    return React.createElement(toolbarElements.FormattingToolbar.Button, {
        className: 'bn-button',
        label,
        mainTooltip: label,
        icon: React.createElement('i', {'data-lucide': icon, 'aria-hidden': 'true', style: { 'margin-right': 0 }}),
        onClick: () => { onAction(editor, selectedImg); },
    });
};

const CryptDriveReplaceButton = ({uploadImageFromCryptDrive}) => {
    return React.createElement(CryptDriveFileButton, {
        dictKey: 'file_replace',
        icon: 'square-pen',
        onAction: (editor, selectedImg) => {
            uploadImageFromCryptDrive((data) => {
                if (!data?.url) { return; }
                editor.updateBlock(selectedImg, {
                    props: { name: data.name, url: data.url },
                });
            });
        }
    });
}

const CryptDriveDownloadButton = ({downloadImage}) => {
    return React.createElement(CryptDriveFileButton, {
        dictKey: 'file_download',
        icon: 'hard-drive-download',
        onAction: (editor, selectedImg) => {
            downloadImage(selectedImg.props.url, selectedImg.props.name)
        }
    });
}
const CALLOUT_TYPES = [
    { title: 'Info', value: 'info', icon: 'info', color: 'blue' },
    { title: 'Warning', value: 'warning', icon: 'triangle-alert', color: 'yellow' },
    { title: 'Error', value: 'error', icon: 'circle-x', color: 'red' },
    { title: 'Success', value: 'success', icon: 'circle-check', color: 'green' }
];

const calloutIcon = (t) => React.createElement('span',
    { key: t.value, className: 'cp-callout-icon', contentEditable: false },
    React.createElement('i', { 'data-lucide': t.icon, 'aria-hidden': 'true' }));

const createCallout = createReactBlockSpec(
    {
        type: 'callout',
        propSchema: {
            textAlignment: defaultProps.textAlignment,
            textColor: defaultProps.textColor,
            kind: { default: 'info', values: CALLOUT_TYPES.map((t) => t.value) }
        },
        content: 'inline'
    },
    {
        render: ({ block, editor, contentRef }) => {
            const current = CALLOUT_TYPES.find((t) => t.value === block.props.kind);
            const icon = calloutIcon(current);
            const picker = !editor.isEditable ? icon : React.createElement(Menu, { withinPortal: false, position: 'bottom-start' },
                React.createElement(Menu.Target, null, icon),
                React.createElement(Menu.Dropdown, null,
                    CALLOUT_TYPES.map((t) => React.createElement(Menu.Item, {
                        key: t.value,
                        leftSection: calloutIcon(t),
                        onClick: () => editor.updateBlock(block, { props: { kind: t.value } })
                    }, t.title))
                )
            );
            return React.createElement(Alert, { color: current.color, icon: picker, radius: 'sm', className: 'cp-callout', style: { width: '100%' } },
                React.createElement('div', { className: 'inline-content', ref: contentRef })
            );
        }
    }
);

const schema = withMultiColumn(withPageBreak(BlockNoteSchema.create().extend({
    blockSpecs: { 
        codeBlock: createCodeBlockSpec(codeBlockOptions),
        diagram: createReactDiagramBlockSpec(),
        callout: createCallout(),
        mathBlock: createReactMathBlockSpec()
    },
    inlineContentSpecs : {
        math: createReactInlineMathSpec()
    }
})));

const getCryptDriveMenuItems = (editor, uploadImageFromCryptDrive) => {
    const items = getDefaultReactSlashMenuItems(editor)
        .filter((item) => !['video', 'audio', 'file'].includes(item.key))
        .map((item) => {
            if (item.key !== 'image') { return item; }
            return {
                ...item,
                group: 'CryptDrive',
                onItemClick: () => {
                    uploadImageFromCryptDrive((data) => {
                        if (!data?.url) { return; }
                        insertOrUpdateBlockForSlashMenu(editor, {
                            type: 'image',
                            props: { name: data.name, url: data.url },
                        });
                    });
                },
            };
        });
    const calloutItem = {
        key: 'callout',
        title: 'Callout',
        subtext: 'Add a callout block',
        group: items.find((i) => i.key === 'paragraph')?.group,
        icon: React.createElement('i', { 'data-lucide': 'lightbulb', 'aria-hidden': 'true' }),
        onItemClick: () => {
            const block = editor.getTextCursorPosition().block;
            editor.updateBlock(block, { type: 'callout' });
        }
    };
    return [
        [calloutItem],
        getMathSlashMenuItems(editor),
        getDiagramSlashMenuItems(editor),
        getMultiColumnSlashMenuItems(editor),
        getPageBreakReactSlashMenuItems(editor)
    ].reduce((acc, extra) => combineByGroup(acc, extra), items);

};

// Creates a BlockNote editor and mounts it into `element`
// `options.view` contains the BlockNoteView props (theme, editable, etc),
// everything else is passed to BlockNoteEditor.create
// If 'collaboration' is set, options are wrapped using withCollaboration
const useBlockNoteEditor = (element, { view = {}, comments, ...options } = {}) => {
    if (comments && options.collaboration) {
        const ydoc = options.collaboration.fragment.doc;
        const threadStore = new YjsThreadStore(
            comments.userId,
            ydoc.getMap('threads'),
            new DefaultThreadStoreAuth(comments.userId, comments.role)
        );
        options.extensions = [
            ...(options.extensions || []),
            CommentsExtension({ threadStore, resolveUsers: comments.userStore })
        ];
    }
    options.schema = schema;
    options.dictionary = { ...locales.en, math: mathLocales.en, diagram: diagramLocales.en, multi_column: multiColumnLocales.en };
    options.dropCursor = multiColumnDropCursor;
    options.extensions = [...(options.extensions || []), syntaxHighlighter];
    const editor = BlockNoteEditor.create(
        options.collaboration ? withCollaboration(options) : options
    );
    const root = createRoot(element);
    const { uploadImageFromCryptDrive, downloadImage, ...viewProps } = view;
    root.render(React.createElement(BlockNoteView, {...viewProps, editor, filePanel: false, slashMenu: false, formattingToolbar: false },
            React.createElement(SuggestionMenuController, {
                triggerCharacter: '/',
                getItems: async (query) => filterSuggestionItems(
                    getCryptDriveMenuItems(editor, uploadImageFromCryptDrive),
                    query
                ),
            }),
            React.createElement(FormattingToolbarController, {
                formattingToolbar: () => React.createElement(FormattingToolbar, null, 
                    getFormattingToolbarItems()
                    //hide comment option for images (no blocknote support, only for inline text)
                    .map((item) => (item.key === 'addCommentButton' ? React.createElement(HideOnImage, {key: item.key}, item) : item))
                    .map((item) => (item.key === 'replaceFileButton' ? React.createElement(CryptDriveReplaceButton, {key: 'replaceFileButton', uploadImageFromCryptDrive}) : item))
                    .map((item) => (item.key === 'fileDownloadButton'? React.createElement(CryptDriveDownloadButton, {key: 'fileDownloadButton', downloadImage}): item))
                )
            }),
            //React.createElement(ThreadsSidebar, { filter: 'open', sort: 'position' })
        )
    );

    return {
        editor,
        ydoc: options.collaboration?.fragment?.doc,
        provider: options.collaboration?.provider,
        unmount: () => root.unmount()
    };
};

export default { useBlockNoteEditor, YJS: Y, awarenessProtocol, createUserStore };

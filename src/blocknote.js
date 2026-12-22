// SPDX-FileCopyrightText: 2023 XWiki CryptPad Team <contact@cryptpad.org> and contributors
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import { BlockNoteEditor, createUserStore, filterSuggestionItems, insertOrUpdateBlockForSlashMenu,  BlockNoteSchema, defaultProps, combineByGroup, createCodeBlockSpec, withPageBreak , isTouchDevice} from '@blocknote/core';
import { withCollaboration, YjsThreadStore} from '@blocknote/core/yjs';
import { CommentsExtension, DefaultThreadStoreAuth} from "@blocknote/core/comments";
import { BlockNoteView } from '@blocknote/mantine';
import { FormattingToolbar, FormattingToolbarController, SuggestionMenuController, getDefaultReactSlashMenuItems, getFormattingToolbarItems, useBlockNoteEditor as useEditor, ThreadsSidebar, FloatingComposerController, useComponentsContext, useExtension, useExtensionState, useDictionary, useSelectedBlocks, createReactBlockSpec, getPageBreakReactSlashMenuItems, ComponentsContext } from '@blocknote/react';
import { codeBlockOptions, syntaxHighlighter } from '@blocknote/code-block';
import { FilePanelExtension } from '@blocknote/core/extensions';
import { Alert, Menu } from '@mantine/core';
import * as locales from '@blocknote/core/locales';
import { createReactMathBlockSpec, createReactInlineMathSpec, getMathSlashMenuItems, locales as mathLocales } from '@blocknote/math-block';
import { createReactDiagramBlockSpec, getDiagramSlashMenuItems, locales as diagramLocales } from "@blocknote/diagram-block";
import { getMultiColumnSlashMenuItems, multiColumnDropCursor, locales as multiColumnLocales, withMultiColumn } from "@blocknote/xl-multi-column";
import '@blocknote/math-block/style.css';
import '@blocknote/mantine/style.css';

const CRYPTDRIVE_FILE_BLOCKS = ['image', 'video', 'audio', 'file'];

const uploadCryptDriveFile = (uploadFromCryptDrive, blockType, apply) => {
    uploadFromCryptDrive (blockType, (data) => {
        if(!data?.url) { return; }
        apply({ name: data.name, url: data.url});
    });
};

const HideOnFile = ({ children }) => {
    const editor = useEditor();
    const selected = useSelectedBlocks(editor);
    if (selected.some((block) => CRYPTDRIVE_FILE_BLOCKS.includes(block.type))) { return null; }
    return children;
};

// Replace BlockNote file panel with CryptDrive picker
const cryptDriveFilePanel = ({ uploadFromCryptDrive }) => {
    const editor = useEditor();
    const filePanel = useExtension(FilePanelExtension);
    const blockId = useExtensionState(FilePanelExtension);
    React.useEffect(() => {
        if (!blockId) { return; }
        const block = editor.getBlock(blockId);
        filePanel.closeMenu();
        if(!CRYPTDRIVE_FILE_BLOCKS.includes(block?.type)) { return; }
        uploadCryptDriveFile(uploadFromCryptDrive, block.type, (props) => {
            editor.updateBlock(block, {props});
        });
    }, [blockId]);
    return null;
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

const CryptDriveReplaceButton = ({uploadFromCryptDrive}) => {
    return React.createElement(CryptDriveFileButton, {
        dictKey: 'file_replace',
        icon: 'square-pen',
        onAction: (editor, block) => {
            uploadCryptDriveFile (uploadFromCryptDrive, block.type, (props) => {
                editor.updateBlock(block, {props});
            });
        }
    });
};

const CryptDriveDownloadButton = ({downloadImage}) => {
    return React.createElement(CryptDriveFileButton, {
        dictKey: 'file_download',
        icon: 'hard-drive-download',
        onAction: (editor, selectedImg) => {
            downloadImage(selectedImg.props.url, selectedImg.props.name);
        }
    });
};
// keep comment actions even on mobile where there is no hover
const TouchCommentActions = ({ children }) => {
    const components = useComponentsContext();
    const value = React.useMemo(() => {
        const componentComms = components.Comments;
        const comment = componentComms.Comment;
        const TouchComment = (props) => React.createElement(comment, { ...props, showActions: true });
        return { ...components, Comments: { ...componentComms, Comment: TouchComment }};
    }, [components]);
    if (!isTouchDevice()) { return children; }
    return React.createElement(ComponentsContext.Provider, {value}, children);
};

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

const cryptDriveItem = (item, editor, uploadFromCryptDrive) => {
    if(!CRYPTDRIVE_FILE_BLOCKS.includes(item.key)) { return item; }
    const pdfLabel = item.key === 'file' ? {
        title: 'PDF',
        subtext: 'Upload a PDF file from your CryptDrive'
    } : {};
    return {
        ...item,
        ...pdfLabel,
        group: 'CryptDrive',
        onItemClick: () => {
            uploadCryptDriveFile(uploadFromCryptDrive, item.key, (props) => {
                insertOrUpdateBlockForSlashMenu(editor, {
                    type: item.key,
                    props
                });
            });
        }
    };
};

const getCryptDriveMenuItems = (editor, uploadFromCryptDrive) => {
    const items = getDefaultReactSlashMenuItems(editor)
        .map((item) => cryptDriveItem(item, editor, uploadFromCryptDrive));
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
    const { uploadFromCryptDrive, downloadImage, ...viewProps } = view;
    root.render(React.createElement(BlockNoteView, {...viewProps, editor, filePanel: false, slashMenu: false, formattingToolbar: false, comments: false}, // comments = false just hides the floating thread card
            React.createElement(cryptDriveFilePanel, {uploadFromCryptDrive}),
            comments ? React.createElement(FloatingComposerController) : null,
            React.createElement(SuggestionMenuController, {
                triggerCharacter: '/',
                getItems: async (query) => filterSuggestionItems(
                    getCryptDriveMenuItems(editor, uploadFromCryptDrive),
                    query
                ),
            }),
            React.createElement(FormattingToolbarController, {
                floatingUIOptions: { elementProps: { style: {  maxWidth: 'calc(100vw - 1rem)' } } },
                formattingToolbar: () => React.createElement(FormattingToolbar, null, 
                    getFormattingToolbarItems()
                    //hide comment option for media elements (no blocknote support, only for inline text)
                    .map((item) => (item.key === 'addCommentButton' ? React.createElement(HideOnFile, {key: item.key}, item) : item))
                    .map((item) => (item.key === 'replaceFileButton' ? React.createElement(CryptDriveReplaceButton, {key: 'replaceFileButton', uploadFromCryptDrive}) : item))
                    .map((item) => (item.key === 'fileDownloadButton'? React.createElement(CryptDriveDownloadButton, {key: 'fileDownloadButton', downloadImage}): item))
                )
            }),
            comments ? React.createElement(TouchCommentActions, null, 
                React.createElement(ThreadsSidebar, { filter: 'open', sort: 'position' }) // only show open comments - to be changed?
            ) : null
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

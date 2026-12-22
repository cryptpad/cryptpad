// SPDX-FileCopyrightText: 2023 XWiki CryptPad Team <contact@cryptpad.org> and contributors
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// This is the initialization loading the CryptPad libraries
define([
    'jquery',
    '/common/sframe-app-framework.js',
    '/common/common-hash.js',
    '/common/common-util.js',
    '/customize/messages.js', // translation keys
    '/common/hyperscript.js',
    '/common/blocknote-bundle.js',
    '/common/inner/image-util.js',
    '/common/yjs-provider.js',

    'css!/common/blocknote.css',
    'less!/notes/app-notes.less'
    /* Here you can add your own javascript or css to load */
], function (
    $,
    Framework,
    Hash,
    Util,
    Messages,
    h,
    BlockNote,
    ImageUtil,
    YProvider
) {
    const Y = BlockNote.YJS;
    const awarenessProtocol = BlockNote.awarenessProtocol;
    const createUserStore = BlockNote.createUserStore;
    const APP = window.APP = {
        currentVersion: 1,
        locked: true,
    };

    const debug = (x, type) => {
        if (!window.CP_DEV_MODE) { return; }
        console.error(x, type);
    };
    const CRYPTDRIVE_FILE_TYPES = {
        image: ['image/png', 'image/jpeg'],
        video: ['video/'],
        audio: ['audio/'],
        file: ['application/pdf']
    };

    // This is the main initialization loop
    const onFrameworkReady = (framework) => {
        const common = framework._.sfCommon;
        const metadataMgr = common.getMetadataMgr();
        const priv = metadataMgr.getPrivateData();
        const userData = metadataMgr.getUserData();
        const $container = $('#cp-app-notes-editor');

        const $commentsButton = common.createButton('', true, {
            tippy:Messages.comments,
            text: Messages.comments,
            drawer: false,
            icon: 'comments',
            name: 'comments'
        });
        const setCommentsOpen = (open) => {
            $('body').toggleClass('cp-comments-open', open);
            $commentsButton.toggleClass('cp-toolbar-button-active', open);
        };
        $commentsButton.click(() => {
            setCommentsOpen(!$('body').hasClass('cp-comments-open'));
        });
        framework._.toolbar.$bottomR.find('.cp-toolbar-collapse').after($commentsButton);
        new MutationObserver(() => {
            const hasComments = $container.find('.bn-threads-sidebar .bn-thread').length > 0;
            $('body').toggleClass('cp-has-comments', hasComments);
            if(!hasComments) { setCommentsOpen(false); }
        }).observe($container[0], {childList: true, subtree: true});

        const uploadFromCryptDrive = (blockType, cb) => {
            const fileType = CRYPTDRIVE_FILE_TYPES[blockType];
            if (!fileType) { return; }
            common.openFilePicker({
                types: ['file'],
                where: ['root'],
                filter: { fileType: fileType }
            }, (data) => {
                if (!data || data.type !== 'file') { return; }
                common.setPadAttribute('atime', +new Date(), null, data.href);
                cb({
                    name: data.name,
                    url: ImageUtil.getCryptPadUrl(data.src, data.key, data.fileType),
                });
            });
        };

        const yOpts = {};
        const myId = Util.uid();

        let ydoc = new Y.Doc(yOpts);
        const provider = YProvider.create({
            APP, framework, common, ydoc, myId, yOpts, Y, awarenessProtocol
        });

        let content = {
            hashes: {},
            ids: {},
            version: 1
        };
        provider.setContent(content);

        let currentEditor;
        let user = {
            name: userData.name || Messages.anonymous,
            color: userData.color,
            id: `${metadataMgr.getNetfluxId()}-${priv.clientId}`
        };

        const createEditor = async () => {
            const editorEl = h('div#cp-notes-content');
            $container.find('#cp-notes-content').remove();
            $container.append(editorEl);
            const commentUserId = userData.curvePublic || `guest-${priv.clientId || Util.uid()}`; // fallback for guests
            //const commentUserId = userData.curvePublic; // stable across sessions
            const usersMap = ydoc.getMap('users');
            const registerMe = () => usersMap.set(commentUserId, {
                id: commentUserId,
                username: user.name || Messages.anonymous,
                avatarUrl: '' // TODO 
            });
            registerMe();
            APP.registerCommentUser = registerMe;

            const userStore = createUserStore(async (ids) => {
                console.log('resolving users', ids, [...usersMap.keys()]);
                return ids.map((id) => usersMap.get(id) || {
                    id,
                    username: Messages.anonymous,
                    avatarUrl: ''
                });
            });
            //preload userIds for the sidebar
            await userStore.loadUsers([...usersMap.keys()]);
            APP.editor = currentEditor = BlockNote.useBlockNoteEditor(editorEl, {
                trailingBlock: true,
                resolveFileUrl: ImageUtil.resolveImageUrl,
                view: {
                    editable: !priv.readOnly,
                    theme: window.CryptPad_theme === 'dark' ? 'dark' : 'light',
                    uploadFromCryptDrive,
                    downloadImage: ImageUtil.downloadImage
                },
                collaboration: {
                    provider: provider.provider,
                    fragment: ydoc.getXmlFragment('document-store'),
                    user: user,
                    resolveUsers: userStore
                },
                comments: {userId: commentUserId, role:'editor', userStore}
            });
        };
        // mount only after the checkpoint is in the Yjs doc
        let oldCursor;
        provider.provider.on('synced', async (synced) => {
            if (!synced) { return; }
            // If no editor, create it
            if (currentEditor) { return; }
            await createEditor();
            setEditable();
            // Restore previous cursor?
            if (!oldCursor) { return; }
            const { anchor, head } = oldCursor;
            const restore = () => {
                currentEditor.editor._tiptapEditor.commands.setTextSelection({ from: anchor, to: head });
                currentEditor.editor.focus();
                currentEditor.editor._tiptapEditor.off('create', restore);
            };
            currentEditor.editor._tiptapEditor.on('create', restore);
            oldCursor = undefined;
        });

        metadataMgr.onChange(() => {
            const userData = metadataMgr.getUserData();
            if (userData.name !== user.name || userData.color !== user.color) {
                user.name = userData.name || Messages.anonymous;
                user.color = userData.color;
            }
            const netfluxId = metadataMgr.getNetfluxId();
            const priv = metadataMgr.getPrivateData();
            user.id = `${netfluxId}-${priv.clientId}`;
        });

        const removeEditor = () => {
            if (!currentEditor) { return; }
            try {
                const selection = currentEditor.editor._tiptapEditor?.state?.selection;
                if (selection) {
                    oldCursor = {
                        anchor: selection?.$anchor.pos || 0,
                        head: selection?.$head.pos || 0
                    };
                }
                currentEditor.unmount();
                currentEditor.editor._tiptapEditor.destroy();
                currentEditor.ydoc.destroy();
                $container.find('#cp-notes-content').empty();
            } catch (err) {
                console.error(err);
            }
            currentEditor = undefined;
        };

        const setEditable = () => {
            let editable = APP.online && !APP.readOnly && !APP.locked;
            currentEditor?.editor?._tiptapEditor.setEditable(editable);
        };

        provider.onResetUI(async (cpData, data) => {
            ydoc = new Y.Doc(yOpts);
            removeEditor();
            provider.reset(ydoc);
            provider.updateUI(cpData, data, ydoc);
        });

        framework.onEditableChange(function () {
            APP.online = !framework.isLocked(); // connection state
            APP.readonly = framework.isReadOnly(); // access-rights
            if (APP.online) { provider.setIds(); }
            setEditable();
        });
        provider.onLockChange(locked => {
            APP.locked = locked; // rtchannel ready/locked
            setEditable();
        });

        framework.onContentUpdate(function (newContent) {
            debug('New content received from others', newContent.content);
            // Update local content
            content = newContent.content;
            // Update Yjs & rtChannel object
            provider.chainpadContentUpdate(newContent.content);
        });

        framework.setContentGetter(function () {
            debug('Sync my content with others', content);
            return {
                content: content
            };
        });


        framework.onReady(function () {
            // Document is ready, you can initialize your app
            debug('Document is ready:', content);

            if (!content.channel && !Object.keys(content.hashes).length) {
                content.channel = Hash.createChannelId();
                content.ctime ||= +new Date();
                framework.localChange();
            }

            provider.setIds();
            provider.initDoc();
        });

        // Start the framework
        framework.start();
    };

    // Framework initialization
    Framework.create({
        toolbarContainer: '#cp-toolbar',
        contentContainer: '#cp-app-notes-editor'
    }, onFrameworkReady);
});

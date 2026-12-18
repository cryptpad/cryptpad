// SPDX-FileCopyrightText: 2023 XWiki CryptPad Team <contact@cryptpad.org> and contributors
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const factory = (Feedback, Util) => {
    var SP = {};

    var getHistory = function (ctx, client, cb) {
        var c = ctx.clients[client];
        if (!c) { return void cb({error: 'ENOENT'}); }
        var chan = ctx.channels[c.channel];
        if (!chan) { return void cb({error: 'ENOCHAN'}); }
        cb();
        chan.history.forEach(function (msg) {
            ctx.emit('MESSAGE', {
                msg: msg,
                validateKey: chan.validateKey
            }, [client]);
        });
        ctx.emit('HISTORY_SYNCED', {}, [client]);
    };

    const createMetadata = (ctx, data, clientId, cb) => {
        const network = ctx.store.network;
        const hk = network.historyKeeper;

        const { channel, metadata } = data;

        const c = ctx.clients[clientId];
        if (!c && !c.padChan) { return void cb({error: 'EINVAL'}); }

        var txid = Math.floor(Math.random() * 1000000);
        var cfg = {
            txid: txid,
            metadata // { validateKey, linked }
        };
        let wc;
        const onNetworkMsg = function (msg, sender) {
            if (sender !== hk) { return; }
            var parsed = Util.tryParse(msg);
            if (!parsed) { return; }

            // If there is a txid, make sure it's ours or abort
            if (parsed.txid && parsed.txid !== txid) { return; }
            if (parsed.channel && parsed.channel !== channel) { return; }
            if (parsed.state && parsed.state === 1 && parsed.channel) {
                network.off('message', onNetworkMsg);
                wc?.leave();
                cb();
            }
        };
        network.on('message', onNetworkMsg);

        network.join(channel).then((_wc) => {
            wc = _wc;
            const msg = ['GET_HISTORY', channel, cfg];
            network.sendto(hk, JSON.stringify(msg)).then(function () {
                // Nothing to do, wait for onNetworkMsg
            }, function (err) {
                cb({error: err});
            });
        }, (err) => {
            cb({error: err});
        });
    };

    var openChannel = function (ctx, obj, client, cb) {
        var channel = obj.channel;
        var padChan = obj.padChan;
        var network = ctx.store.network;
        var first = true;

        var c = ctx.clients[client];
        var chan = ctx.channels[channel];

        const onError = (err) => {
            // Callback all connecting clients
            ctx.channels[channel].clients.forEach(c => {
                ctx.clients[c]?.cb(err);
            });
        };
        const onReady = () => {
            let chan = ctx.channels[channel];
            chan.ready = true;
            // Callback all connecting clients
            chan.clients.forEach(c => {
                if (chan?.readyPromises[c]) {
                    Promise.all(chan.readyPromises[c]).then(() => {
                        ctx.clients[c]?.cb({ clients: chan.clients });
                    });
                } else {
                    setTimeout(() => {
                        ctx.clients[c]?.cb({ clients: chan.clients });
                    });
                }
            });
        };

        if (!c) { // new tab
            c = ctx.clients[client] = {
                cb: Util.once(cb),
                padChan,
                channel
            };
        } else if (c?.channel !== channel) { // new channel on existing tab
            // Remove client from existing chan
            // and disconnect from chan if needed
            c.cb({ error: 'EINVAL' }); // cancel previous attempt
            ctx.removeClient(client, true);
            c = ctx.clients[client] = {
                cb: Util.once(cb),
                channel
            };
        } else { // same channel existing tab
            return void cb({ clients: chan.clients });
        }

        if (chan) {
            // This channel is already open in another tab

            // ==> Use our netflux ID to create our client ID
            if (!c.id) { c.id = chan.wc.myID + '-' + client; }

            if (chan.ready) {
                getHistory(ctx, client, function () {
                    setTimeout(() => {
                        cb({ clients: chan.clients });
                    });
                });
            } else {
                // send already loaded history
                getHistory(ctx, client, function () {
                    // do nothing,
                    // cb will be called once the channel is ready
                });
            }

            // ==> And push the new tab to the list
            chan.clients.push(client);
            return;
        }

        var txid = Math.floor(Math.random() * 1000000);
        var onOpen = function (wc) {

            ctx.channels[channel] = ctx.channels[channel] || {
                history: [],
                readyPromises: {},
                validateKey: obj.validateKey
            };

            chan = ctx.channels[channel];
            chan.padChan = padChan;

            // Create our client ID using the netflux ID
            if (!c.id) { c.id = wc.myID + '-' + client; }

            // If this is a reconnect, we have a new netflux ID so we're going to fix
            // all our client IDs.
            if (chan.clients) {
                chan.clients.forEach(function (cl) {
                    if (ctx.clients[cl]) {
                        ctx.clients[cl].id = wc.myID + '-' + cl;
                    }
                });
            }

            wc.on('join', function () {
            });
            wc.on('leave', function () {
            });
            wc.on('message', function (msg) {
                chan.history.push(msg);
                ctx.emit('MESSAGE', {
                    msg: msg,
                    validateKey: chan.validateKey
                }, chan.clients);
            });

            chan.wc = wc;
            chan.sendMsg = function (msg, cb) {
                cb = cb || function () {};
                var hash = msg.slice(0, 64);
                wc.bcast(msg).then(function () {
                    chan.history.push(msg);
                    chan.lastKnownHash = hash;
                    cb();
                }, function (err) {
                    cb({error: err});
                });
            };

            if (first) {
                chan.clients = [client];
                chan.lastCpHash = obj.lastCpHash;
                first = false;
            }

            var hk = network.historyKeeper;
            var cfg = {
                txid: txid,
                lastKnownHash: chan.lastKnownHash || chan.lastCpHash,
                metadata: {
                    //forcePlaceholder: true,
                    validateKey: obj.validateKey,
                    linked: obj.padChan
                }
            };
            var msg = ['GET_HISTORY', wc.id, cfg];
            // Add the validateKey if we are the channel creator and we have a validateKey
            if (hk) {
                network.sendto(hk, JSON.stringify(msg)).then(function () {
                }, function (err) {
                    console.error(err);
                });
            }

        };

        network.on('message', function (msg, sender) {
            if (!ctx.channels[channel]) { return; }
            var hk = network.historyKeeper;
            if (sender !== hk) { return; }

            // Parse the message
            var parsed;
            try {
                parsed = JSON.parse(msg);
            } catch (e) {}
            if (!parsed) { return; }

            // If there is a txid, make sure it's ours or abort
            if (parsed.txid && parsed.txid !== txid) { return; }

            // Keep only metadata messages for the current channel
            if (parsed.channel && parsed.channel !== channel) { return; }

            // Ignore the metadata message
            if (parsed.validateKey && parsed.channel) {
                if (!chan.validateKey) {
                    chan.validateKey = parsed.validateKey;
                }
                return;
            }
            // End of history: callback as ready
            if (parsed.state && parsed.state === 1 && parsed.channel) {
                return void onReady();
            }
            if (parsed.error && parsed.channel) {
                if (parsed.error === "EDELETED" && parsed.message) {
                    // If rtChannel deleted with placeholder, abort and make
                    // document read-only
                    chan.wc?.leave();
                    Feedback.send('RTCHANNEL_DELETED', true);
                    return onError({ error: 'EDELETED', reason: parsed.message });
                }
                if (parsed.error === "EUNKNOWN") {
                    let hk = network.historyKeeper;
                    let msg = ['GET_HISTORY', chan?.wc.id, { txid }];
                    network.sendto(hk, JSON.stringify(msg));
                    return;
                }
                return void onReady();
            }

            // If there is a txid, make sure it's ours or abort
            if (Array.isArray(parsed) && parsed[0] && parsed[0] !== txid) {
                return;
            }

            msg = parsed[4];

            // Keep only the history for our channel
            if (parsed[3] !== channel) { return; }

            var hash = msg.slice(0,64);
            if (hash === chan.lastKnownHash || hash === chan.lastCpHash) { return; }

            chan.lastKnownHash = hash;

            // Make sure ready is sent after all messages are received by inner
            const prom = {};
            if (!chan.ready) {
                chan.clients.forEach(cId => {
                    chan.readyPromises[cId] ||= [];
                    let p = new Promise(resolve => {
                        prom[cId] = resolve;
                    });
                    chan.readyPromises[cId].push(p);
                });
            }
            let cb = chan.ready ? undefined : cId => {
                try { prom[cId](); } catch (e) {}
            };

            // Emit the message to each client
            ctx.emit('MESSAGE', {
                msg: msg,
            }, chan.clients, cb);
            chan.history.push(msg);
        });

        network.join(channel).then(onOpen, function (err) {
            return void cb({error: err});
        });

        network.on('reconnect', function () {
            if (!ctx.channels[channel]) { return; }
            network.join(channel).then(onOpen, function (err) {
                console.error(err);
            });
        });
    };

    var sendMessage = function (ctx, data, clientId, cb) {
        var c = ctx.clients[clientId];
        if (!c) { return void cb({ error: 'NOT_IN_CHANNEL' }); }
        var chan = ctx.channels[c.channel];
        if (!chan) { return void cb({ error: 'INVALID_CHANNEL' }); }
        // Prepare the callback: broadcast the message to the other local tabs
        // if the message is sent
        var _cb = function (obj) {
            if (obj && obj.error) { return void cb(obj); }
            ctx.emit('MESSAGE', {
                msg: data.msg
            }, chan.clients.filter(function (cl) {
                return cl !== clientId;
            }));
            cb();
        };
        // Send the message
        if (data.isCp) {
            return void chan.sendMsg(data.isCp, _cb);
        }
        chan.sendMsg(data.msg, _cb);
    };

    var reencrypt = function (ctx, data, cId, cb) {
        var channel = data.channel;
        var network = ctx.store.network;

        var hk = network.historyKeeper;
        const txid = Math.floor(Math.random() * 1000000);

        var onOpen = function (wc) {
            const sendEncrypted = () => {
                data.msgs.forEach(function (msg) {
                    wc.bcast(msg);
                });
                wc.leave();
                cb();
            };

            const onDirectMessage = (msg, sender) => {
                // Ignore messages for others
                if (sender !== hk) { return; }
                try {
                    const parsed = JSON.parse(msg);
                    if (parsed?.txid !== txid) { return; }
                    if (!parsed.channel) { return; }

                    // Remove listener and send re-encrypted messages
                    network.off('message', onDirectMessage);
                    sendEncrypted();
                } catch (e) { console.error(e); }
            };

            network.on('message', onDirectMessage);

            var cfg = {
                txid: txid,
                metadata: data.metadata
            };
            var msg = ['GET_HISTORY', wc.id, cfg];
            network.sendto(hk, JSON.stringify(msg));
        };

        ctx.store.anon_rpc.send("IS_NEW_CHANNEL", channel, function (e, response) {
            if (e) { return void cb({error: e}); }
            var isNew;
            if (response && response.length && typeof(response[0]) === 'object') {
                isNew = response[0].isNew;
            } else {
                cb({error: 'INVALID_RESPONSE'});
            }
            if (!isNew) { return void cb({error: 'EEXISTS'}); }

            // Channel is new: we can push our reencrypted history
            network.join(channel).then(onOpen, function (err) {
                return void cb({error: err});
            });
        });
    };

    var leaveChannel = function (ctx, padChan) {
        // Leave channel and prevent reconnect when we leave a pad
        Object.keys(ctx.channels).some(function (rtChan) {
            var channel = ctx.channels[rtChan];
            if (channel.padChan !== padChan) { return; }
            if (channel.wc) { channel.wc.leave(); }
            delete ctx.channels[rtChan];
            return true;
        });
    };

    // Remove the client from all its channels when a tab is closed
    var removeClient = function (ctx, clientId, newChan) {
        var filter = function (c) {
            return c !== clientId;
        };

        // Remove the client from our channels
        var chan;
        for (var k in ctx.channels) {
            chan = ctx.channels[k];
            chan.clients = chan.clients.filter(filter);
            if (chan.clients.length === 0) {
                if (chan.wc) { chan.wc.leave(); }
                delete ctx.channels[k];
            }
        }

        if (ctx.clients[clientId] && !newChan) {
            var oldChannel = ctx.clients[clientId].channel;
            var oldChan = ctx.channels[oldChannel];
            if (oldChan) {
                ctx.emit('LEAVE', {id: clientId}, [oldChan.clients[0]]);
            }
            delete ctx.clients[clientId];
        }
    };



    SP.init = function (cfg, waitFor, emit) {
        var sp = {};
        var ctx = {
            store: cfg.store,
            emit: emit,
            channels: {},
            clients: {}
        };

        sp.removeClient = ctx.removeClient = function (clientId, newChan) {
            removeClient(ctx, clientId, newChan);
        };
        sp.leavePad = function (padChan) {
            leaveChannel(ctx, padChan);
        };
        sp.execCommand = function (clientId, obj, cb) {
            var cmd = obj.cmd;
            var data = obj.data;
            if (cmd === 'SEND_MESSAGE') {
                return void sendMessage(ctx, data, clientId, cb);
            }
            if (cmd === 'OPEN_CHANNEL') {
                return void openChannel(ctx, data, clientId, cb);
            }
            if (cmd === 'GET_HISTORY') {
                return void getHistory(ctx, clientId, cb);
            }
            if (cmd === 'CREATE_METADATA') {
                return void createMetadata(ctx, data, clientId, cb);
            }
            if (cmd === 'REENCRYPT') {
                return void reencrypt(ctx, data, clientId, cb);
            }
        };

        return sp;
    };

    return SP;
};

module.exports = factory(
    require('../../common/common-feedback'),
    require('../../common/common-util')
);

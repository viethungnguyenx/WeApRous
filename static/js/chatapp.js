// ============ WebRTC P2P Connection Class ============
class WebRTCConnection {
    constructor(localPeerId, remotePeerId, signalingCallback) {
        this.localPeerId = localPeerId;
        this.remotePeerId = remotePeerId;
        this.signalingCallback = signalingCallback; // Function to send signals
        this.pc = null;
        this.dataChannel = null;
        this.isInitiator = false;
        this.connectionState = 'new';
        this.messageHandler = null;
        
        // Signaling state tracking
        this.makingOffer = false;
        
        // Queue for ICE candidates received before remote description
        this.pendingIceCandidates = [];
        
        // ICE servers configuration (public STUN servers)
        this.iceServers = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
                { urls: 'stun:stun2.l.google.com:19302' },
                { urls: 'stun:stun3.l.google.com:19302' },
                { urls: 'stun:stun4.l.google.com:19302' }
            ],
            iceCandidatePoolSize: 10,
            iceTransportPolicy: 'all',
            bundlePolicy: 'max-bundle',
            rtcpMuxPolicy: 'require'
        };
        
        // Connection timeout
        this.connectionTimeout = null;
        this.maxConnectionTime = 30000; // 30 seconds max
        this.iceGatheringTimeout = null;
        this.maxIceGatheringTime = 5000; // 5 seconds for ICE gathering
        
        console.log(`[WebRTC] Connection created: ${localPeerId} <-> ${remotePeerId}`);
    }
    
    async createConnection(isInitiator = false) {
        this.isInitiator = isInitiator;
        
        // Clear any existing timeout
        if (this.connectionTimeout) {
            clearTimeout(this.connectionTimeout);
        }
        
        // Set connection timeout
        this.connectionTimeout = setTimeout(() => {
            if (this.connectionState !== 'connected') {
                console.warn(`⏰ [WebRTC] Connection timeout with ${this.remotePeerId}`);
                this.close();
            }
        }, this.maxConnectionTime);
        
        try {
            // Create RTCPeerConnection
            this.pc = new RTCPeerConnection(this.iceServers);
            
            // Handle ICE candidates with batching
            this.pc.onicecandidate = (event) => {
                if (event.candidate) {
                    console.log(`[WebRTC] 🧊 ICE candidate generated (${event.candidate.type})`);
                    // Send candidate immediately
                    this.signalingCallback({
                        type: 'ice_candidate',
                        candidate: event.candidate,
                        from: this.localPeerId,
                        to: this.remotePeerId
                    });
                } else {
                    console.log(`[WebRTC] ✅ ICE gathering complete`);
                    // Clear ICE gathering timeout
                    if (this.iceGatheringTimeout) {
                        clearTimeout(this.iceGatheringTimeout);
                        this.iceGatheringTimeout = null;
                    }
                }
            };
            
            // Monitor ICE gathering state
            this.pc.onicegatheringstatechange = () => {
                console.log(`[WebRTC] ICE gathering state: ${this.pc.iceGatheringState}`);
                if (this.pc.iceGatheringState === 'complete') {
                    if (this.iceGatheringTimeout) {
                        clearTimeout(this.iceGatheringTimeout);
                        this.iceGatheringTimeout = null;
                    }
                }
            };
            
            // Monitor connection state with auto-retry
            this.pc.onconnectionstatechange = () => {
                this.connectionState = this.pc.connectionState;
                console.log(`[WebRTC] Connection state: ${this.connectionState}`);
                
                if (this.connectionState === 'connected') {
                    console.log(`✅ [WebRTC] P2P connection established with ${this.remotePeerId}`);
                    // Clear connection timeout
                    if (this.connectionTimeout) {
                        clearTimeout(this.connectionTimeout);
                        this.connectionTimeout = null;
                    }
                    if (this.iceGatheringTimeout) {
                        clearTimeout(this.iceGatheringTimeout);
                        this.iceGatheringTimeout = null;
                    }
                } else if (this.connectionState === 'failed') {
                    console.log(`❌ [WebRTC] Connection failed with ${this.remotePeerId} - attempting ICE restart`);
                    if (this.connectionTimeout) {
                        clearTimeout(this.connectionTimeout);
                        this.connectionTimeout = null;
                    }
                    // Try ICE restart
                    this.restartIce();
                } else if (this.connectionState === 'disconnected') {
                    console.log(`⚠️ [WebRTC] Connection disconnected with ${this.remotePeerId}`);
                    if (this.connectionTimeout) {
                        clearTimeout(this.connectionTimeout);
                        this.connectionTimeout = null;
                    }
                }
            };
            
            // Monitor ICE connection state
            this.pc.oniceconnectionstatechange = () => {
                const state = this.pc.iceConnectionState;
                console.log(`[WebRTC] ICE state: ${state}`);
                
                if (state === 'failed') {
                    console.error(`❌ [WebRTC] ICE connection failed with ${this.remotePeerId}`);
                } else if (state === 'disconnected') {
                    console.warn(`⚠️ [WebRTC] ICE connection disconnected with ${this.remotePeerId}`);
                }
            };
            
            // Negotiation needed - only initiator creates offer
            this.pc.onnegotiationneeded = async () => {
                // Only initiator should create offer via negotiationneeded
                if (!this.isInitiator) {
                    console.log(`[WebRTC] ⚠️ Negotiation needed but not initiator - ignoring`);
                    return;
                }
                
                try {
                    console.log(`[WebRTC] 🔄 Initiator creating offer for ${this.remotePeerId}`);
                    this.makingOffer = true;
                    await this.pc.setLocalDescription();
                    this.signalingCallback({
                        type: 'offer',
                        sdp: this.pc.localDescription,
                        from: this.localPeerId,
                        to: this.remotePeerId
                    });
                    console.log(`[WebRTC] ✅ Offer sent to ${this.remotePeerId}`);
                } catch (err) {
                    console.error('[WebRTC] Error in negotiation:', err);
                } finally {
                    this.makingOffer = false;
                }
            };
            
            // If initiator, create data channel (triggers negotiationneeded)
            if (isInitiator) {
                console.log(`[WebRTC] 🚀 YOU are INITIATOR - creating data channel`);
                this.dataChannel = this.pc.createDataChannel('chat', {
                    ordered: true,
                    maxRetransmits: 3
                });
                this.setupDataChannel(this.dataChannel);
                console.log(`[WebRTC] Data channel created, waiting for negotiationneeded event...`);
                // onnegotiationneeded will be called automatically
            } else {
                console.log(`[WebRTC] 📞 YOU are RECEIVER - waiting for data channel`);
                // If not initiator, wait for data channel from remote
                this.pc.ondatachannel = (event) => {
                    console.log(`[WebRTC] 📥 Data channel received from initiator`);
                    this.dataChannel = event.channel;
                    this.setupDataChannel(this.dataChannel);
                };
            }
            
            return true;
        } catch (error) {
            console.error('[WebRTC] Failed to create connection:', error);
            return false;
        }
    }
    
    setupDataChannel(channel) {
        channel.onopen = () => {
            console.log(`✅ [WebRTC] Data channel opened with ${this.remotePeerId}`);
            this.connectionState = 'connected';
        };
        
        channel.onclose = () => {
            console.log(`[WebRTC] Data channel closed with ${this.remotePeerId}`);
            this.connectionState = 'closed';
        };
        
        channel.onerror = (error) => {
            console.error(`[WebRTC] Data channel error:`, error);
        };
        
        channel.onmessage = (event) => {
            console.log(`[WebRTC] Message received from ${this.remotePeerId}`);
            if (this.messageHandler) {
                try {
                    const data = JSON.parse(event.data);
                    this.messageHandler(data);
                } catch (e) {
                    console.error('[WebRTC] Failed to parse message:', e);
                }
            }
        };
    }
    
    async handleSignal(signal) {
        try {
            if (signal.type === 'offer') {
                console.log(`[WebRTC] 📥 Offer received from ${this.remotePeerId}`);
                
                if (!this.pc) {
                    await this.createConnection(false);
                }
                
                // Check for unexpected offer collision
                if (this.makingOffer) {
                    console.warn(`[WebRTC] ⚠️ Offer collision detected! Both sides creating offers.`);
                    console.warn(`[WebRTC] This shouldn't happen with explicit initiator logic.`);
                    // Receiver should never make offer, so this is unexpected
                    // But still process the offer
                }
                
                // Receiver always accepts offer from initiator
                console.log(`[WebRTC] Receiver processing offer from initiator`);
                
                await this.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                console.log(`[WebRTC] ✅ Remote description set (offer)`);
                
                // Process any pending ICE candidates after setting remote description
                await this.processPendingIceCandidates();
                
                // Create answer
                const answer = await this.pc.createAnswer();
                await this.pc.setLocalDescription(answer);
                
                console.log(`[WebRTC] 📤 Answer created and sent to ${this.remotePeerId}`);
                this.signalingCallback({
                    type: 'answer',
                    sdp: answer,
                    from: this.localPeerId,
                    to: this.remotePeerId
                });
                
            } else if (signal.type === 'answer') {
                console.log(`[WebRTC] 📥 Answer received from ${this.remotePeerId}`);
                
                if (!this.isInitiator) {
                    console.warn(`[WebRTC] ⚠️ Received answer but we are not initiator!`);
                    return false;
                }
                
                await this.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                console.log(`[WebRTC] ✅ Remote description set (answer)`);
                
                // Process any pending ICE candidates after setting remote description
                await this.processPendingIceCandidates();
                
            } else if (signal.type === 'ice_candidate') {
                console.log(`[WebRTC] ICE candidate received from ${this.remotePeerId}`);
                
                // 🆕 Check if remote description is set
                if (this.pc && this.pc.remoteDescription && this.pc.remoteDescription.type) {
                    // Remote description is set, add candidate immediately
                    if (signal.candidate) {
                        await this.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
                        console.log(`[WebRTC] ✅ ICE candidate added`);
                    }
                } else {
                    // Remote description not set yet, queue the candidate
                    console.log(`[WebRTC] ⏳ Queueing ICE candidate (remote description not set yet)`);
                    this.pendingIceCandidates.push(signal.candidate);
                }
            }
            
            return true;
        } catch (error) {
            console.error('[WebRTC] Failed to handle signal:', error);
            return false;
        }
    }
    
    async processPendingIceCandidates() {
        if (this.pendingIceCandidates.length > 0) {
            console.log(`[WebRTC] 📥 Processing ${this.pendingIceCandidates.length} pending ICE candidates`);
            
            for (const candidate of this.pendingIceCandidates) {
                try {
                    if (candidate) {
                        await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
                        console.log(`[WebRTC] ✅ Queued ICE candidate added`);
                    }
                } catch (error) {
                    console.error('[WebRTC] Failed to add queued ICE candidate:', error);
                }
            }
            
            // Clear the queue
            this.pendingIceCandidates = [];
        }
    }
    
    async waitForIceCandidates(timeout = 1000) {
        // Wait for at least one ICE candidate or timeout
        return new Promise((resolve) => {
            const startTime = Date.now();
            const checkInterval = setInterval(() => {
                if (this.pc.iceGatheringState === 'complete' || Date.now() - startTime > timeout) {
                    clearInterval(checkInterval);
                    resolve();
                }
            }, 100);
        });
    }
    
    async restartIce() {
        if (!this.pc || this.pc.connectionState === 'closed') return;
        
        try {
            console.log(`[WebRTC] 🔄 Restarting ICE for ${this.remotePeerId}`);
            
            if (this.isInitiator) {
                // Create new offer with iceRestart
                const offer = await this.pc.createOffer({ iceRestart: true });
                await this.pc.setLocalDescription(offer);
                
                this.signalingCallback({
                    type: 'offer',
                    sdp: offer,
                    from: this.localPeerId,
                    to: this.remotePeerId
                });
                
                console.log(`[WebRTC] 📤 ICE restart offer sent to ${this.remotePeerId}`);
            }
        } catch (error) {
            console.error('[WebRTC] ICE restart failed:', error);
        }
    }
    
    sendMessage(message, isBroadcast = false) {
        if (this.dataChannel && this.dataChannel.readyState === 'open') {
            const data = JSON.stringify({
                from: this.localPeerId,
                to: this.remotePeerId,
                message: message,
                timestamp: Date.now(),
                isBroadcast: isBroadcast
            });
            this.dataChannel.send(data);
            console.log(`[WebRTC] Message sent to ${this.remotePeerId} via data channel ${isBroadcast ? '(broadcast)' : ''}`);
            return true;
        } else {
            console.warn(`[WebRTC] Data channel not ready (state: ${this.dataChannel?.readyState || 'null'})`);
            return false;
        }
    }
    
    isConnected() {
        return this.dataChannel && this.dataChannel.readyState === 'open';
    }
    
    close() {
        if (this.dataChannel) {
            this.dataChannel.close();
            this.dataChannel = null;
        }
        if (this.pc) {
            this.pc.close();
            this.pc = null;
        }
        // Clear pending ICE candidates
        this.pendingIceCandidates = [];
        console.log(`[WebRTC] Connection closed with ${this.remotePeerId}`);
    }
}


// ============ Main Chat Application ============
class ChatApp {
    constructor() {
        this.currentUser = null;
        this.currentChannel = 'general';
        this.currentPrivateChat = null;
        this.peers = [];
        this.messages = []; // Legacy array - kept for compatibility
        this.messagesByContext = {}; // New: Store messages by context (channel or peer)
        this.isLoggedIn = false;
        this.lastPrivateMessageCheck = {};
        this.previousPeerCount = 0;
        this.heartbeatInterval = null;
        this.lastPeerRefreshTime = 0; // Throttle peer refresh
        this.peerRefreshCooldown = 3000; // Minimum 3 seconds between refreshes
        
        const baseUrl = window.location.protocol + "//" + window.location.host;
        this.apiBaseUrl = baseUrl;
        this.trackerUrl = baseUrl;
        
        // Hybrid chat mode
        this.mode = 'websocket'; // 'websocket' (client-server) or 'webrtc' (p2p)
        this.ws = null;
        this.wsUrl = 'ws://' + window.location.hostname + ':8765';
        this.backendCheckInterval = null;
        this.periodicUpdateInterval = null;
        this.wsReconnectAttempts = 0;
        this.maxReconnectAttempts = 3;
        
        // 🆕 WebRTC P2P connections
        this.webrtcConnections = new Map(); // peerId -> WebRTCConnection
        this.webrtcPollInterval = null;
        this.webrtcPollErrorCount = 0;
        
        // Cache DOM elements
        this.elements = {};
        
        this.init();
    }
    
    cacheElements() {
        // Cache frequently used elements
        this.elements = {
            loginForm: document.getElementById('login-form'),
            messageForm: document.getElementById('message-form'),
            messageInput: document.getElementById('message-input'),
            messageType: document.getElementById('message-type'),
            targetPeer: document.getElementById('target-peer'),
            messageContainer: document.getElementById('message-container'),
            peerList: document.getElementById('peer-list'),
            peerCount: document.getElementById('peer-count'),
            username: document.getElementById('username'),
            password: document.getElementById('password'),
            loginError: document.getElementById('login-error'),
            loginSection: document.getElementById('login-section'),
            chatSection: document.getElementById('chat-section'),
            currentUser: document.getElementById('current-user'),
            logoutBtn: document.getElementById('logout-btn'),
            connectionStatus: document.getElementById('connection-status'),
            messageStatus: document.getElementById('message-status'),
            modeIndicator: document.getElementById('mode-indicator'),
            modeSelect: document.getElementById('mode-select'),
            connectAllPeersBtn: document.getElementById('connect-all-peers'),
            refreshPeersBtn: document.getElementById('refresh-peers'),
            clearChatBtn: document.getElementById('clear-chat'),
            channelList: document.getElementById('channel-list'),
            currentChannelHeader: document.getElementById('current-channel')
        };
    }
    
    init() {
        this.cacheElements();
        this.bindEvents();
        this.updateConnectionStatus('disconnected');
        this.startPeriodicUpdates();
        this.setupBeforeUnloadHandler();
        // Set initial mode from selector
        this.mode = this.elements.modeSelect.value;
        this.updateModeIndicator();
    }
    
    handleModeChange(newMode) {
        if (this.mode === newMode) return;
        
        console.log(`🔄 User switching mode: ${this.mode} -> ${newMode}`);
        
        const previousMode = this.mode;
        this.mode = newMode;
        
        // Reset reconnect attempts when manually changing mode
        this.wsReconnectAttempts = 0;
        
        if (this.isLoggedIn) {
            // Initialize new mode
            if (newMode === 'websocket') {
                // Ensure WebSocket is connected (needed for both modes)
                if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                    this.addSystemMessage('🌐 Switching to WebSocket mode...');
                    this.connectWebSocket();
                } else {
                    this.addSystemMessage('🌐 Switched to WebSocket mode (messages via server)');
                }
                // Note: WebRTC connections remain active for potential use
            } else if (newMode === 'webrtc') {
                // Ensure WebSocket is connected (needed for signaling)
                if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                    this.addSystemMessage('🔗 WebRTC mode (WebSocket offline - pure P2P)');
                } else {
                    this.addSystemMessage('🔗 Switched to WebRTC mode (P2P direct messaging)');
                }
                this.addSystemMessage('💡 Use "Connect" button to establish WebRTC with peers');
            }
        }
        
        this.updateModeIndicator();
    }
    
    autoSwitchToWebRTCMode() {
        console.log('🔄 Auto-switching to WebRTC mode due to WebSocket failure');
        
        // Update mode
        this.mode = 'webrtc';
        if (this.elements.modeSelect) {
            this.elements.modeSelect.value = 'webrtc';
        }
        
        // Update UI
        this.updateConnectionStatus('webrtc-offline');
        this.updateModeIndicator();
        
        // Show message to user
        this.addSystemMessage('⚠️ WebSocket server unavailable');
        this.addSystemMessage('🔗 Automatically switched to WebRTC P2P mode');
        this.addSystemMessage('💡 Click "Connect All WebRTC" to establish peer connections');
        
        // Note: DO NOT clear chat history - just switched mode
        // If in private chat, keep the context
        
        // Reset reconnect attempts
        this.wsReconnectAttempts = 0;
        
        console.log('✅ Successfully switched to WebRTC mode');
    }

    // ============ WebSocket P2P Methods ============
    

    
    async connectWebSocket() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            return;
        }
        
        try {
            console.log('Connecting to WebSocket:', this.wsUrl);
            this.ws = new WebSocket(this.wsUrl);
            
            this.ws.onopen = () => {
                console.log('✅ WebSocket connected');
                this.wsReconnectAttempts = 0;
                
                // Register with WebSocket server
                this.ws.send(JSON.stringify({
                    type: 'register',
                    username: this.currentUser
                }));
                
                this.updateConnectionStatus('connected-p2p');
                this.addSystemMessage('✅ Connected to P2P network');
            };
            
            this.ws.onmessage = (event) => {
                this.handleWebSocketMessage(event.data);
            };
            
            this.ws.onerror = (error) => {
                console.error('WebSocket error:', error);
                this.updateConnectionStatus('error');
            };
            
            this.ws.onclose = () => {
                console.log('WebSocket disconnected');
                const wasConnected = this.ws !== null;
                this.ws = null;
                
                // Auto-switch to WebRTC mode if WebSocket fails and user is logged in
                if (wasConnected && this.isLoggedIn) {
                    console.log('⚠️ WebSocket connection lost');
                    
                    // Try to reconnect a few times
                    if (this.wsReconnectAttempts < this.maxReconnectAttempts) {
                        this.wsReconnectAttempts++;
                        console.log(`Reconnecting... attempt ${this.wsReconnectAttempts}`);
                        this.addSystemMessage(`⏳ Reconnecting to WebSocket... (${this.wsReconnectAttempts}/${this.maxReconnectAttempts})`);
                        setTimeout(() => this.connectWebSocket(), 2000);
                    } else {
                        // Failed to reconnect - automatically switch to WebRTC mode
                        console.log('❌ WebSocket reconnection failed - auto-switching to WebRTC mode');
                        this.autoSwitchToWebRTCMode();
                    }
                } else {
                    this.updateConnectionStatus('disconnected');
                }
            };
            
        } catch (error) {
            console.error('Failed to connect WebSocket:', error);
            this.updateConnectionStatus('error');
        }
    }
    
    handleWebSocketMessage(data) {
        try {
            const message = JSON.parse(data);
            console.log('WebSocket message received:', message);
            
            switch (message.type) {
                case 'registered':
                    console.log('Registered successfully:', message.username);
                    // Request peer list
                    this.ws.send(JSON.stringify({ type: 'get_peers' }));
                    break;
                    
                case 'peer_list':
                    this.updateP2PPeerList(message.peers);
                    break;
                    
                case 'direct_message':
                    const type = message.from === this.currentUser ? 'own' : 'other';
                    // ALWAYS store the message in its context (even if not currently viewing)
                    // Determine who we're chatting with
                    const peerInContext = message.from === this.currentUser ? message.to : message.from;
                    
                    // Store message with explicit context
                    this.addMessageToContext(peerInContext, message.from, message.message, type, message.timestamp * 1000, false);
                    
                    // Show notification if not currently in that chat
                    if (this.currentPrivateChat !== message.from && message.from !== this.currentUser) {
                        this.showPrivateMessageNotification(message.from, message.message);
                    }
                    break;
                    
                case 'broadcast_message':
                    // Skip if this is our own message (already displayed when sent)
                    if (message.from === this.currentUser) {
                        console.log('[WebSocket] Skipping own broadcast message (already displayed)');
                        break;
                    }
                    // Always show received broadcasts with 'broadcast-received' type (pink color)
                    // addMessage will handle context filtering (only show in general)
                    this.addMessage(message.from, message.message, 'broadcast-received', message.timestamp * 1000, false);
                    break;
                    
                case 'message_sent':
                    console.log('Message delivery status:', message);
                    break;
                    
                case 'typing':
                    console.log(`${message.from} is typing...`);
                    break;
                
                case 'webrtc_signal':
                    // 🆕 WebRTC signaling через WebSocket
                    this.handleWebRTCSignal(message.from, message.signal);
                    break;
                    
                case 'webrtc_error':
                    console.error('[WebRTC] Error:', message.message);
                    break;
            }
        } catch (error) {
            console.error('Error handling WebSocket message:', error);
        }
    }
    
    updateP2PPeerList(peers) {
        // Update peers from WebSocket
        this.peers = peers.map(peer => ({
            peer_id: peer.username,
            ip: 'WebSocket',
            port: 'P2P',
            online: peer.online
        }));
        
        this.updatePeerList();
        this.updateTargetPeerSelect();
    }
    
    updateModeIndicator() {
        const modeIndicator = this.elements.modeIndicator;
        if (modeIndicator) {
            if (this.mode === 'websocket') {
                modeIndicator.textContent = '🌐 WebSocket';
                modeIndicator.className = 'mode-indicator websocket';
                // In websocket mode, button just refreshes peer list
                if (this.elements.connectAllPeersBtn) {
                    this.elements.connectAllPeersBtn.style.display = 'inline-block';
                    this.elements.connectAllPeersBtn.textContent = 'Connect All WebRTC';
                }
            } else if (this.mode === 'webrtc') {
                modeIndicator.textContent = '🔗 WebRTC';
                modeIndicator.className = 'mode-indicator webrtc';
                // Show "Connect All" for WebRTC mesh
                if (this.elements.connectAllPeersBtn) {
                    this.elements.connectAllPeersBtn.style.display = 'inline-block';
                    this.elements.connectAllPeersBtn.textContent = 'Connect All WebRTC';
                }
            }
        }
    }

    // ============ WebRTC P2P Methods ============
    
    async createWebRTCConnection(peerId, isInitiator = false) {
        if (this.webrtcConnections.has(peerId)) {
            console.log(`[WebRTC] Connection already exists with ${peerId}`);
            return this.webrtcConnections.get(peerId);
        }
        
        const connection = new WebRTCConnection(
            this.currentUser,
            peerId,
            (signal) => this.sendWebRTCSignal(peerId, signal)
        );
        
        // Set message handler for both direct and broadcast messages
        connection.messageHandler = (data) => {
            console.log('[WebRTC] Data channel message:', data);
            
            // Check if this is a broadcast message
            const isBroadcast = data.isBroadcast || false;
            
            if (isBroadcast) {
                // Broadcast message - always use 'broadcast-received' type
                // addMessage will ensure it only shows in general channel
                this.addMessage(data.from, data.message, 'broadcast-received', data.timestamp, false);
            } else {
                // Direct message - store in specific peer context
                const type = data.from === this.currentUser ? 'own' : 'other';
                const peerInContext = data.from === this.currentUser ? data.to : data.from;
                // Use addMessageToContext to ensure message is stored even if chat not open
                this.addMessageToContext(peerInContext, data.from, data.message, type, data.timestamp, false);
                
                // Show notification if not currently in that chat
                if (this.currentPrivateChat !== data.from && data.from !== this.currentUser) {
                    this.showPrivateMessageNotification(data.from, data.message);
                }
            }
        };
        
        this.webrtcConnections.set(peerId, connection);
        
        const success = await connection.createConnection(isInitiator);
        if (!success) {
            this.webrtcConnections.delete(peerId);
            return null;
        }
        
        console.log(`✅ [WebRTC] Connection initialized with ${peerId} (initiator: ${isInitiator})`);
        return connection;
    }
    
    async connectToAllPeersWebRTC() {
        const otherPeers = this.peers.filter(peer => peer.peer_id !== this.currentUser);
        
        if (otherPeers.length === 0) {
            this.addSystemMessage('⚠️ No peers available to connect');
            return;
        }
        
        this.addSystemMessage(`🔗 YOU are initiating WebRTC to ${otherPeers.length} peer(s)...`);
        
        let successCount = 0;
        // Add staggered delays to avoid overwhelming the signaling
        const connectionPromises = otherPeers.map(async (peer, index) => {
            // Add base delay + small random jitter
            const baseDelay = index * 500;
            const jitter = Math.random() * 200; // 0-200ms random
            const totalDelay = baseDelay + jitter;
            
            if (index > 0) {
                await new Promise(resolve => setTimeout(resolve, totalDelay));
            }
            
            const peerId = peer.peer_id;
            const existingConn = this.webrtcConnections.get(peerId);
            
            // Skip if already connected
            if (existingConn && existingConn.isConnected()) {
                console.log(`[WebRTC] Already connected to ${peerId}`);
                successCount++;
                return true;
            }
            
            // YOU clicked "Connect All", so YOU are the initiator for all connections
            const shouldInitiate = true;
            
            try {
                const connection = await this.createWebRTCConnection(peerId, shouldInitiate);
                if (connection) {
                    console.log(`✅ [WebRTC] YOU initiated connection to ${peerId}`);
                    return true;
                }
                return false;
            } catch (error) {
                console.error(`[WebRTC] Failed to connect to ${peerId}:`, error);
                return false;
            }
        });
        
        const results = await Promise.all(connectionPromises);
        const initiatedCount = results.filter(r => r).length;
        
        this.updatePeerList();
        
        // Check connection status after delay (give more time for connections to establish)
        const checkConnection = async (attempt = 0) => {
            const connectedCount = Array.from(this.webrtcConnections.values())
                .filter(conn => conn.isConnected()).length;
            
            const connectingCount = Array.from(this.webrtcConnections.values())
                .filter(conn => conn.connectionState === 'connecting' || conn.connectionState === 'new').length;
            
            if (connectingCount > 0 && attempt < 3) {
                // Still connecting, check again
                this.addSystemMessage(
                    `⏳ Connecting... ${connectedCount}/${otherPeers.length} peers connected, ${connectingCount} pending`
                );
                setTimeout(() => checkConnection(attempt + 1), 5000);
            } else {
                this.addSystemMessage(
                    `🌐 WebRTC Mesh: ${connectedCount}/${otherPeers.length} peers connected`
                );
            }
            this.updatePeerList();
        };
        
        setTimeout(() => checkConnection(0), 5000);
    }
    
    async sendWebRTCSignal(toPeer, signal) {
        // Send via WebSocket if available
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'webrtc_signal',
                from: this.currentUser,
                to: toPeer,
                signal: signal
            }));
            console.log(`[WebRTC] Signal sent via WebSocket to ${toPeer}`);
        }
        // Or via HTTP backend
        else if (this.mode === 'client-server') {
            try {
                await this.makeRequest('POST', '/webrtc-signal', {
                    from_peer: this.currentUser,
                    to_peer: toPeer,
                    signal: signal
                });
                console.log(`[WebRTC] Signal sent via HTTP to ${toPeer}`);
            } catch (error) {
                console.error('[WebRTC] Failed to send signal via HTTP:', error);
            }
        }
    }
    
    async handleWebRTCSignal(fromPeer, signal) {
        console.log(`[WebRTC] 📨 Handling signal from ${fromPeer}:`, signal.type);
        
        let connection = this.webrtcConnections.get(fromPeer);
        
        if (!connection) {
            // Only create connection if we receive offer (receiver role)
            if (signal.type === 'offer') {
                console.log(`[WebRTC] 📥 Received offer from ${fromPeer} - acting as RECEIVER`);
                // Remote peer is initiator, we are receiver (isInitiator = false)
                connection = await this.createWebRTCConnection(fromPeer, false);
            } else if (signal.type === 'answer' || signal.type === 'ice_candidate') {
                // We should already have connection if receiving answer/candidate
                console.warn(`[WebRTC] ⚠️ Received ${signal.type} but no connection exists with ${fromPeer}`);
                console.warn(`[WebRTC] This shouldn't happen - connection should exist before receiving ${signal.type}`);
                // Don't create connection for answer/ice_candidate if it doesn't exist
                return;
            }
        }
        
        if (connection) {
            const success = await connection.handleSignal(signal);
            if (!success) {
                console.error(`[WebRTC] ❌ Failed to handle ${signal.type} from ${fromPeer}`);
            }
        } else {
            console.error(`[WebRTC] ❌ Could not create/find connection for ${fromPeer}`);
        }
    }
    
    async pollWebRTCSignals() {
        // Only poll if in client-server mode and not using WebSocket
        if (this.mode !== 'client-server' || (this.ws && this.ws.readyState === WebSocket.OPEN)) {
            return;
        }
        
        try {
            const response = await this.makeRequest('POST', '/webrtc-poll', {
                peer_id: this.currentUser
            });
            
            // Reset error counter on success
            this.webrtcPollErrorCount = 0;
            
            if (response.status === 'success' && response.signals && response.signals.length > 0) {
                console.log(`[WebRTC] 📥 Polled ${response.signals.length} signals`);
                
                // 🆕 Log signal types for debugging
                const signalTypes = response.signals.map(s => s.signal.type).join(', ');
                console.log(`[WebRTC] Signal types: [${signalTypes}]`);
                
                for (const signalData of response.signals) {
                    await this.handleWebRTCSignal(signalData.from, signalData.signal);
                }
            }
        } catch (error) {
            // Increment error counter
            this.webrtcPollErrorCount = (this.webrtcPollErrorCount || 0) + 1;
            
            // Stop polling after 3 consecutive failures (backend likely offline)
            if (this.webrtcPollErrorCount >= 3) {
                console.log('[WebRTC] Backend offline, stopping WebRTC polling');
                this.stopWebRTCPolling();
                // Switch to P2P mode
                await this.switchToP2PMode();
            } else {
                console.warn(`[WebRTC] Poll error (${this.webrtcPollErrorCount}/3):`, error.message);
            }
        }
    }
    
    startWebRTCPolling() {
        if (this.webrtcPollInterval) return;
        
        // Reset error counter
        this.webrtcPollErrorCount = 0;
        
        this.webrtcPollInterval = setInterval(() => {
            if (this.isLoggedIn && this.mode === 'client-server') {
                this.pollWebRTCSignals();
            }
        }, 1000); // Poll every 1 second
    }
    
    stopWebRTCPolling() {
        if (this.webrtcPollInterval) {
            clearInterval(this.webrtcPollInterval);
            this.webrtcPollInterval = null;
        }
    }
    
    closeAllWebRTCConnections() {
        for (const [peerId, connection] of this.webrtcConnections) {
            connection.close();
        }
        this.webrtcConnections.clear();
        console.log('[WebRTC] All connections closed');
    }


    setupBeforeUnloadHandler() {

        const cleanup = () => {
            if (this.isLoggedIn && this.currentUser) {
                // Cleanup backend if in client-server mode
                if (this.mode === 'client-server') {
                    const blob = new Blob(
                        [JSON.stringify({ peer_id: this.currentUser })],
                        { type: 'application/json' }
                    );
                    navigator.sendBeacon(this.trackerUrl + '/peer-offline', blob);

                    fetch(this.trackerUrl + '/peer-offline', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ peer_id: this.currentUser }),
                        keepalive: true
                    }).catch(err => console.log('Cleanup fetch failed:', err));
                }
                
                // Cleanup WebSocket
                if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                    this.ws.close();
                }
            }
        };

        window.addEventListener('beforeunload', cleanup);
        window.addEventListener('unload', cleanup);
        window.addEventListener('pagehide', cleanup);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                console.log('Tab hidden - maintaining heartbeat');
            } else {
                console.log('Tab visible - resuming activity');
                if (this.isLoggedIn) {
                    this.refreshPeers();
                }
            }
        });
    }
    
    bindEvents() {
        this.elements.loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            this.handleLogin();
        });
        
        this.elements.messageForm.addEventListener('submit', (e) => {
            e.preventDefault();
            this.handleSendMessage();
        });
        
        this.elements.messageType.addEventListener('change', (e) => {
            this.handleMessageTypeChange(e.target.value);
        });
        
        this.elements.refreshPeersBtn.addEventListener('click', () => {
            this.refreshPeers();
        });
        
        this.elements.connectAllPeersBtn.addEventListener('click', () => {
            if (this.mode === 'webrtc') {
                this.connectToAllPeersWebRTC();
            } else {
                this.connectToAllPeers();
            }
        });
        
        this.elements.clearChatBtn.addEventListener('click', () => {
            this.clearChat();
        });

        this.elements.logoutBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            await this.handleLogout();
        });
        
        this.elements.modeSelect.addEventListener('change', (e) => {
            this.handleModeChange(e.target.value);
        });
        
        // Handle channel clicks
        if (this.elements.channelList) {
            this.elements.channelList.addEventListener('click', (e) => {
                const channelItem = e.target.closest('.channel');
                if (channelItem) {
                    this.selectChannel(channelItem.dataset.channel);
                }
            });
        }
    }
    
    selectChannel(channelName) {
        // Switch back to general channel (broadcast mode)
        this.currentPrivateChat = null;
        this.currentChannel = channelName || 'general';
        
        // Update UI
        if (this.elements.currentChannelHeader) {
            const icon = channelName === 'logs' ? '📋' : '#';
            this.elements.currentChannelHeader.textContent = `${icon} ${this.currentChannel}`;
        }
        
        // Disable input for logs channel (read-only)
        const messageForm = this.elements.messageForm;
        if (messageForm) {
            if (channelName === 'logs') {
                messageForm.style.display = 'none';
            } else {
                messageForm.style.display = 'flex';
                // Set message type to broadcast
                if (this.elements.messageType) {
                    this.elements.messageType.value = 'broadcast';
                    this.handleMessageTypeChange('broadcast');
                }
            }
        }
        
        // Update active channel in sidebar
        if (this.elements.channelList) {
            const channels = this.elements.channelList.querySelectorAll('.channel');
            channels.forEach(ch => {
                if (ch.dataset.channel === channelName) {
                    ch.classList.add('active');
                } else {
                    ch.classList.remove('active');
                }
            });
        }
        
        // Switch to appropriate context
        const context = channelName === 'logs' ? 'logs' : 'general';
        this.switchChatContext(context);
        
        // Update peer list to remove active-chat highlight
        this.updatePeerList();
        
        // Log channel switch in logs only
        if (channelName === 'logs') {
            this.addLogMessage(`Viewing system logs and notifications`);
        } else {
            // Log to logs channel only, not display in general
            this.addLogMessage(`Switched to # ${this.currentChannel}`);
        }
    }
    
    
    async handleLogin() {
        const username = this.elements.username.value.trim();
        const password = this.elements.password.value.trim();
        
        // Validate input
        if (!username) {
            this.showError('login-error', 'Username is required');
            return;
        }
        
        if (!password) {
            this.showError('login-error', 'Password is required');
            return;
        }
        
        if (username.length < 3) {
            this.showError('login-error', 'Username must be at least 3 characters');
            return;
        }
        
        // Login based on selected mode
        if (this.mode === 'websocket') {
            // WebSocket mode - connect via WebSocket server
            this.currentUser = username;
            this.isLoggedIn = true;
            this.showChatSection();
            this.updateConnectionStatus('connecting');
            this.addLogMessage(`Welcome ${username}! Connecting to WebSocket...`);
            
            // Try to connect to WebSocket
            try {
                await this.connectWebSocket();
                
                // Wait a bit to see if connection succeeds
                await new Promise(resolve => setTimeout(resolve, 2000));
                
                if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                    // WebSocket failed, auto-switch to WebRTC
                    console.log('[Login] WebSocket unavailable, switching to WebRTC');
                    await this.autoSwitchToWebRTCMode();
                }
            } catch (error) {
                console.error('[Login] WebSocket connection error:', error);
                await this.autoSwitchToWebRTCMode();
            }
            
        } else if (this.mode === 'webrtc') {
            // WebRTC mode - P2P connections
            this.currentUser = username;
            this.isLoggedIn = true;
            this.showChatSection();
            this.updateConnectionStatus('connected-webrtc');
            this.addLogMessage(`Welcome ${username}! Ready for WebRTC P2P.`);
            
            // Connect to WebSocket for signaling only
            await this.connectWebSocket();
        }
    }
    
    async registerAsPeer() {
        try {
            const peerPort = Math.floor(Math.random() * 10000) + 50000;
            const currentIp = window.location.hostname;

            await this.makeRequest('POST', '/submit-info', {
                peer_id: this.currentUser,
                ip: currentIp, 
                port: peerPort
            });
            
            this.addLogMessage('Registered as peer successfully');

            this.startHeartbeat();
            
        } catch (error) {
            console.error('Peer registration error:', error);
        }
    }

    startHeartbeat() {
        // Only send heartbeat in client-server mode
        if (this.heartbeatInterval) return;
        
        this.heartbeatInterval = setInterval(async () => {
            if (this.isLoggedIn && this.currentUser && this.mode === 'client-server') {
                try {
                    await this.makeRequest('POST', '/heartbeat', {
                        peer_id: this.currentUser
                    });
                    console.log('Heartbeat sent');
                } catch (error) {
                    console.error('Heartbeat error:', error);
                }
            }
        }, 30000);
    }

    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    }
    
    
    async refreshPeers() {
        // Throttle: Only refresh if enough time has passed
        const now = Date.now();
        if (now - this.lastPeerRefreshTime < this.peerRefreshCooldown) {
            console.log('[Throttle] Skipping peer refresh (too soon)');
            return;
        }
        this.lastPeerRefreshTime = now;
        
        // Always get peers from WebSocket in both modes
        await this.refreshPeersFromWebSocket();
    }
    
    async refreshPeersFromBackend() {
        try {
            const response = await this.makeRequest('GET', '/get-list');
            if (response.status === 'success') {
                const newPeers = response.peers || [];
                const otherPeers = newPeers.filter(peer => peer.peer_id !== this.currentUser);

                if (this.previousPeerCount !== otherPeers.length) {
                    const diff = otherPeers.length - this.previousPeerCount;
                    if (this.previousPeerCount > 0) {
                        if (diff > 0) {
                            console.log(`${diff} peer(s) joined`);
                        } else if (diff < 0) {
                            console.log(`${Math.abs(diff)} peer(s) left`);
                        }
                    }
                    this.previousPeerCount = otherPeers.length;
                }
                
                this.peers = newPeers;
                this.updatePeerList();
                this.updateTargetPeerSelect();
            }
        } catch (error) {
            console.error('Refresh peers error:', error);
        }
    }
    
    async refreshPeersFromWebSocket() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'get_peers' }));
        }
    }
    
    updatePeerList() {
        const peerList = this.elements.peerList;
        const peerCount = this.elements.peerCount;
        const otherPeers = this.peers.filter(peer => peer.peer_id !== this.currentUser);
        
        if (!peerList || !peerCount) return;
        
        // Count WebRTC connections
        const webrtcConnectedCount = Array.from(this.webrtcConnections.values())
            .filter(conn => conn.isConnected()).length;
        
        peerList.innerHTML = '';
        otherPeers.forEach(peer => {
            const li = document.createElement('li');
            li.className = 'peer';

            if (this.currentPrivateChat === peer.peer_id) {
                li.classList.add('active-chat');
            }
            
            // Check WebRTC connection status
            const webrtcConn = this.webrtcConnections.get(peer.peer_id);
            const isWebRTCConnected = webrtcConn && webrtcConn.isConnected();
            const statusClass = isWebRTCConnected ? 'peer-status webrtc' : 'peer-status';
            const connectionType = isWebRTCConnected ? '🔗 WebRTC' : '🌐 WebSocket';
            
            li.innerHTML = `
                <div class="${statusClass}"></div>
                <div class="peer-info">
                    <span class="peer-name">${peer.peer_id}</span>
                    <small class="peer-connection">${connectionType}</small>
                </div>
                <button class="peer-connect-btn" data-peer="${peer.peer_id}">
                    ${isWebRTCConnected ? '✓ Connected' : 'Connect'}
                </button>
            `;
            
            // Click on peer name to open chat
            const peerInfo = li.querySelector('.peer-info');
            peerInfo.addEventListener('click', () => {
                this.selectPeerForDirectMessage(peer.peer_id);
            });
            
            // Click on Connect button to establish WebRTC
            const connectBtn = li.querySelector('.peer-connect-btn');
            connectBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handlePeerConnect(peer.peer_id);
            });
            
            peerList.appendChild(li);
        });
        
        // Update peer count with WebRTC info
        if (webrtcConnectedCount > 0) {
            peerCount.textContent = `${otherPeers.length} (🔗${webrtcConnectedCount})`;
        } else {
            peerCount.textContent = otherPeers.length;
        }
    }
    
    updateTargetPeerSelect() {
        const select = this.elements.targetPeer;
        if (!select) return;
        
        const currentSelection = select.value;
        select.innerHTML = '<option value="">Select Peer...</option>';
        
        const otherPeers = this.peers.filter(peer => peer.peer_id !== this.currentUser);
        otherPeers.forEach(peer => {
            const option = document.createElement('option');
            option.value = peer.peer_id;
            option.textContent = peer.peer_id;
            if (peer.peer_id === currentSelection) option.selected = true;
            select.appendChild(option);
        });
    }

    async handlePeerConnect(peerId) {
        const webrtcConn = this.webrtcConnections.get(peerId);
        
        if (webrtcConn && webrtcConn.isConnected()) {
            this.addSystemMessage(`Already connected to ${peerId} via WebRTC`);
            return;
        }
        
        // User who clicks Connect is ALWAYS the initiator
        const shouldInitiate = true;
        
        this.addSystemMessage(`Connecting to ${peerId} via WebRTC...`);
        
        try {
            const connection = await this.createWebRTCConnection(peerId, shouldInitiate);
            if (connection) {
                console.log(`✅ [WebRTC] YOU are INITIATOR connecting to ${peerId}`);
                this.updatePeerList();
                
                // Wait a bit to see if connection succeeds
                setTimeout(() => {
                    if (connection.isConnected()) {
                        this.addSystemMessage(`✅ WebRTC P2P connection established with ${peerId}`);
                    } else {
                        this.addSystemMessage(`⏳ Still establishing WebRTC with ${peerId}... (may take 5-10s)`);
                    }
                    this.updatePeerList();
                }, 1500);
            } else {
                this.addSystemMessage(`❌ Failed to initialize WebRTC with ${peerId}`);
            }
        } catch (error) {
            console.error('[WebRTC] Connection error:', error);
            this.addSystemMessage(`❌ Error connecting to ${peerId}`);
        }
    }
    
    selectPeerForDirectMessage(peerId) {
        this.currentPrivateChat = peerId;

        this.elements.messageType.value = 'direct';
        this.handleMessageTypeChange('direct');
        
        const select = this.elements.targetPeer;
        if (!select.querySelector(`option[value="${peerId}"]`)) {
            const option = document.createElement('option');
            option.value = peerId;
            option.textContent = peerId;
            select.appendChild(option);
        }
        select.value = peerId;
        
        // Update channel header to show private chat
        if (this.elements.currentChannelHeader) {
            this.elements.currentChannelHeader.textContent = `💬 ${peerId}`;
        }
        
        // Remove active state from channels
        if (this.elements.channelList) {
            const channels = this.elements.channelList.querySelectorAll('.channel');
            channels.forEach(ch => ch.classList.remove('active'));
        }

        // Switch to private chat context and restore messages
        this.switchChatContext(`private_${peerId}`);
        
        // Clear notification badge for this peer
        this.clearPeerNotificationBadge(peerId);
        
        // Only fetch messages if we don't have any stored yet
        if (!this.messagesByContext[`private_${peerId}`] || this.messagesByContext[`private_${peerId}`].length === 0) {
            this.getPrivateMessages(peerId);
        }
        
        this.updatePeerList();
        if (this.elements.messageInput) {
            this.elements.messageInput.focus();
        }
    }
    
    handleMessageTypeChange(type) {
        const targetPeerSelect = this.elements.targetPeer;
        if (!targetPeerSelect) return;
        
        targetPeerSelect.style.display = (type === 'direct') ? 'block' : 'none';

        if (type === 'broadcast') {
            if (this.currentPrivateChat) {
                this.currentPrivateChat = null;
                // Switch back to general channel
                this.switchChatContext('general');
                this.updatePeerList();
            }
        }
    }
    
    
    async handleSendMessage() {
        const messageInput = this.elements.messageInput;
        const messageType = this.elements.messageType.value;
        const targetPeer = this.elements.targetPeer.value;
        const message = messageInput.value.trim();
        
        if (!message) return;
        
        // Validate message type
        if (messageType === 'direct' && !targetPeer) {
            this.updateMessageStatus('Please select a peer for direct message');
            return;
        }
        
        try {
            // Add message with appropriate type
            const msgType = messageType === 'broadcast' ? 'broadcast' : 'own';
            this.addMessage(this.currentUser, message, msgType, null, true);
            messageInput.value = '';

            // Route message based on type
            if (messageType === 'broadcast') {
                // Broadcast handling
                if (this.mode === 'webrtc') {
                    // Try WebRTC mesh broadcast first
                    const sentCount = await this.broadcastViaWebRTC(message);
                    if (sentCount > 0) {
                        this.updateMessageStatus(`Broadcast sent via WebRTC to ${sentCount} peer(s)`);
                    } else {
                        // Fallback to WebSocket
                        await this.sendMessageViaWebSocket('broadcast', null, message);
                        this.updateMessageStatus('Broadcast sent via WebSocket');
                    }
                } else {
                    // WebSocket mode - always via server
                    await this.sendMessageViaWebSocket('broadcast', null, message);
                    this.updateMessageStatus('Broadcast sent to all peers');
                }
            } else if (messageType === 'direct' && targetPeer) {
                // Direct message - try WebRTC in webrtc mode, else WebSocket
                if (this.mode === 'webrtc') {
                    const sent = await this.sendMessageViaWebRTC(targetPeer, message);
                    if (sent) {
                        console.log('✅ Message sent via WebRTC');
                        this.updateMessageStatus('Sent via WebRTC P2P');
                        return;
                    } else {
                        // Fallback to WebSocket
                        console.log('⚠️ WebRTC not available, using WebSocket fallback');
                        this.updateMessageStatus('Sent via WebSocket (WebRTC not ready)');
                        await this.sendMessageViaWebSocket('direct', targetPeer, message);
                    }
                } else {
                    // WebSocket mode
                    await this.sendMessageViaWebSocket('direct', targetPeer, message);
                }
            }
            
        } catch (error) {
            console.error('Send message error:', error);
            this.updateMessageStatus('Network error');
        }
    }
    
    async sendMessageViaWebRTC(targetPeer, message) {
        let connection = this.webrtcConnections.get(targetPeer);
        
        // Check if connected
        if (connection && connection.isConnected()) {
            return connection.sendMessage(message, false);
        } else {
            console.log(`[WebRTC] Connection not ready for ${targetPeer}`);
            if (!connection) {
                console.log(`[WebRTC] 💡 Hint: Click "Connect" button to establish P2P connection`);
            }
            return false;
        }
    }
    
    async broadcastViaWebRTC(message) {
        const connectedPeers = Array.from(this.webrtcConnections.entries())
            .filter(([peerId, conn]) => conn.isConnected());
        
        if (connectedPeers.length === 0) {
            console.log('[WebRTC] No WebRTC connections available for broadcast');
            return 0;
        }
        
        console.log(`[WebRTC] Broadcasting to ${connectedPeers.length} connected peer(s)`);
        
        let successCount = 0;
        for (const [peerId, connection] of connectedPeers) {
            const sent = connection.sendMessage(message, true); // true = isBroadcast
            if (sent) {
                successCount++;
                console.log(`[WebRTC] Broadcast delivered to ${peerId}`);
            }
        }
        
        return successCount;
    }
    
    async sendMessageViaBackend(messageType, targetPeer, message) {
        let response;
        if (messageType === 'broadcast') {
            response = await this.makeRequest('POST', '/broadcast-peer', {
                from_peer: this.currentUser,
                message: message,
                channel: this.currentChannel
            });

        } else if (messageType === 'direct' && targetPeer) {
            response = await this.makeRequest('POST', '/send-peer', {
                from_peer: this.currentUser,
                to_peer: targetPeer,
                message: message
            });
            
            if (response && response.status === 'success') {
                setTimeout(() => {
                    this.getPrivateMessages(targetPeer);
                }, 200);
            }
        }
        
        if (response && response.status === 'success') {
            this.updateMessageStatus('Message sent');
        } else {
            this.updateMessageStatus('Failed to send message');
        }
    }
    
    async sendMessageViaWebSocket(messageType, targetPeer, message) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            this.updateMessageStatus('WebSocket not connected');
            return;
        }
        
        if (messageType === 'broadcast') {
            this.ws.send(JSON.stringify({
                type: 'broadcast',
                from: this.currentUser,
                message: message
            }));
        } else if (messageType === 'direct' && targetPeer) {
            this.ws.send(JSON.stringify({
                type: 'direct_message',
                from: this.currentUser,
                to: targetPeer,
                message: message
            }));
        }
        
        this.updateMessageStatus('Message sent via P2P');
    }
    
    async connectToAllPeers() {
        const otherPeers = this.peers.filter(peer => peer.peer_id !== this.currentUser);
        let connectedCount = 0;
        
        for (const peer of otherPeers) {
            try {
                const response = await this.makeRequest('POST', '/connect-peer', {
                    from_peer: this.currentUser,
                    to_peer: peer.peer_id
                });
                if (response.status === 'success') connectedCount++;
            } catch (error) { console.error(error); }
        }
        this.addSystemMessage(`Connected to ${connectedCount} out of ${otherPeers.length} peers`);
    }
    
    addMessageToContext(peerUsername, sender, content, type = 'other', serverTimestamp = null, isPending = false) {
        // Store message in specific peer's private chat context
        const context = `private_${peerUsername}`;
        const cleanSender = sender ? sender.trim() : 'Unknown';
        const cleanContent = content ? content.trim() : '';
        
        // Check for duplicates
        if (serverTimestamp) {
            if (!this.messagesByContext[context]) {
                this.messagesByContext[context] = [];
            }
            
            const alreadyExists = this.messagesByContext[context].some(m => m.timestamp === serverTimestamp);
            if (alreadyExists) {
                console.log(`[Message] Duplicate detected in ${context}, skipping`);
                return;
            }
        }
        
        // Create message element
        const messageElement = document.createElement('div');
        messageElement.className = `message ${type}`;
        if (isPending) messageElement.classList.add('msg-pending');
        
        const displayTime = serverTimestamp ? new Date(serverTimestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
        
        messageElement.innerHTML = `
            <div class="message-header">${this.escapeHtml(cleanSender)}</div>
            <div class="message-content">${this.escapeHtml(cleanContent)}</div>
            <div class="message-time">${displayTime}</div>
        `;
        
        // Store message in context
        if (!this.messagesByContext[context]) {
            this.messagesByContext[context] = [];
        }
        
        this.messagesByContext[context].push({
            sender: cleanSender,
            content: cleanContent,
            timestamp: serverTimestamp,
            type: type,
            isPending: isPending,
            element: messageElement,
            context: context
        });
        
        // Only append to DOM if we're currently viewing this context
        const currentContext = this.currentPrivateChat ? `private_${this.currentPrivateChat}` : 'general';
        if (context === currentContext) {
            const messageContainer = this.elements.messageContainer;
            if (messageContainer) {
                messageContainer.appendChild(messageElement);
                messageContainer.scrollTop = messageContainer.scrollHeight;
            }
        } else {
            console.log(`[Message] Stored message in ${context} (not currently viewing)`);
        }
        
        // Add notification badge to peer in sidebar
        this.addPeerNotificationBadge(peerUsername);
    }
    
    addMessage(sender, content, type = 'other', serverTimestamp = null, isPending = false) {
        const cleanSender = sender ? sender.trim() : 'Unknown';
        const cleanContent = content ? content.trim() : '';
        
        // Determine context (which conversation this message belongs to)
        let context = 'general'; // Default to general channel
        
        // Broadcasts ALWAYS go to general channel only
        if (type === 'broadcast' || type === 'broadcast-received') {
            context = 'general';
        }
        // Direct messages go to specific private chat
        else if (type === 'own' || type === 'other') {
            if (this.currentPrivateChat) {
                context = `private_${this.currentPrivateChat}`;
            } else if (type === 'own' && this.elements.targetPeer && this.elements.targetPeer.value) {
                // Outgoing direct message
                context = `private_${this.elements.targetPeer.value}`;
            } else {
                // Direct message without specific context
                // This shouldn't happen anymore - use addMessageToContext instead
                console.warn('[Message] Direct message called without context - use addMessageToContext()');
                return;
            }
        }
        // System messages go to logs only
        else if (type === 'system') {
            context = 'logs';
        }

        // Check for duplicates
        if (serverTimestamp) {
            if (!this.messagesByContext[context]) {
                this.messagesByContext[context] = [];
            }
            
            const alreadyExists = this.messagesByContext[context].some(m => m.timestamp === serverTimestamp);
            if (alreadyExists) return;
        }

        // Handle pending message replacement
        if (serverTimestamp && !isPending) {
            if (!this.messagesByContext[context]) {
                this.messagesByContext[context] = [];
            }
            
            const pendingIdx = this.messagesByContext[context].findIndex(m => 
                m.isPending && 
                m.sender === cleanSender && 
                m.content === cleanContent
            );

            if (pendingIdx !== -1) {
                const pendingMsg = this.messagesByContext[context][pendingIdx];
                pendingMsg.timestamp = serverTimestamp;
                pendingMsg.isPending = false;
                
                if (pendingMsg.element) {
                    pendingMsg.element.classList.remove('msg-pending');
                    const timeDiv = pendingMsg.element.querySelector('.message-time');
                    if (timeDiv) {
                        timeDiv.textContent = new Date(serverTimestamp).toLocaleTimeString();
                    }
                }
                return;
            }
        }

        const messageContainer = this.elements.messageContainer;
        if (!messageContainer) {
            console.warn('Message container not found');
            return;
        }
        
        const messageElement = document.createElement('div');
        
        if (type === 'system' || cleanSender === 'System') {
            messageElement.className = 'message system';
        } else if (type === 'broadcast' || type === 'broadcast-received') {
            messageElement.className = `message ${type}`;
            if (isPending) messageElement.classList.add('msg-pending');
        } else {
            messageElement.className = `message ${type}`;
            if (isPending) messageElement.classList.add('msg-pending');
        }

        const displayTime = serverTimestamp ? new Date(serverTimestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
        
        if (type === 'system' || cleanSender === 'System') {
            messageElement.innerHTML = `
                <div class="message-content">${this.escapeHtml(cleanContent)}</div>
                <div class="message-time">${displayTime}</div>
            `;
        } else if (type === 'broadcast' || type === 'broadcast-received') {
            const broadcastLabel = type === 'broadcast' ? '📢 Broadcast' : '📢 Broadcast from';
            const senderDisplay = type === 'broadcast' ? 'You' : cleanSender;
            messageElement.innerHTML = `
                <div class="message-header">
                    <span class="broadcast-label">${broadcastLabel}</span>
                    <span class="sender-name">${this.escapeHtml(senderDisplay)}</span>
                </div>
                <div class="message-content">${this.escapeHtml(cleanContent)}</div>
                <div class="message-time">${displayTime}</div>
            `;
        } else {
            messageElement.innerHTML = `
                <div class="message-header">${this.escapeHtml(cleanSender)}</div>
                <div class="message-content">${this.escapeHtml(cleanContent)}</div>
                <div class="message-time">${displayTime}</div>
            `;
        }
        
        // Only append if we're in the right context
        const currentContext = this.currentPrivateChat ? `private_${this.currentPrivateChat}` : 'general';
        if (context === currentContext) {
            messageContainer.appendChild(messageElement);
            messageContainer.scrollTop = messageContainer.scrollHeight;
        }
        
        // Store message in context
        if (!this.messagesByContext[context]) {
            this.messagesByContext[context] = [];
        }
        
        this.messagesByContext[context].push({
            sender: cleanSender,
            content: cleanContent,
            timestamp: serverTimestamp,
            type: type,
            isPending: isPending,
            element: messageElement,
            context: context
        });
        
        // Legacy array (kept for compatibility)
        this.messages.push({
            sender: cleanSender,
            content: cleanContent,
            timestamp: serverTimestamp,
            type: type,
            isPending: isPending,
            element: messageElement
        });
    }
    
    addSystemMessage(content) {
        // Only add to logs channel (không hiển thị trong chat boxes)
        this.addLogMessage(content);
    }
    
    addLogMessage(content) {
        const context = 'logs';
        const timestamp = new Date().toLocaleTimeString();
        
        // Create message element
        const messageElement = document.createElement('div');
        messageElement.className = 'message log';
        messageElement.innerHTML = `
            <div class="message-content">📋 ${this.escapeHtml(content)}</div>
            <div class="message-time">${timestamp}</div>
        `;
        
        // Store in logs context
        if (!this.messagesByContext[context]) {
            this.messagesByContext[context] = [];
        }
        
        this.messagesByContext[context].push({
            sender: 'System',
            content: content,
            timestamp: Date.now(),
            type: 'log',
            isPending: false,
            element: messageElement,
            context: context
        });
        
        // Show if currently viewing logs
        if (this.currentChannel === 'logs') {
            const messageContainer = this.elements.messageContainer;
            if (messageContainer) {
                messageContainer.appendChild(messageElement);
                messageContainer.scrollTop = messageContainer.scrollHeight;
            }
        }
        
        // Update notification badge on logs channel
        this.updateLogsNotificationBadge();
    }
    
    updateLogsNotificationBadge() {
        // Only show badge if not currently viewing logs
        if (this.currentChannel === 'logs') return;
        
        const logsChannel = document.querySelector('.channel[data-channel="logs"]');
        if (logsChannel) {
            // Add notification dot
            if (!logsChannel.querySelector('.notification-badge')) {
                const badge = document.createElement('span');
                badge.className = 'notification-badge';
                logsChannel.appendChild(badge);
            }
        }
    }
    
    addPeerNotificationBadge(peerUsername) {
        // Don't show badge if currently viewing this peer's chat
        if (this.currentPrivateChat === peerUsername) return;
        
        const peerList = this.elements.peerList;
        if (!peerList) return;
        
        // Find peer element
        const peerItems = peerList.querySelectorAll('.peer');
        peerItems.forEach(li => {
            const peerName = li.querySelector('.peer-name');
            if (peerName && peerName.textContent === peerUsername) {
                // Add notification badge if not exists
                if (!li.querySelector('.notification-badge')) {
                    const badge = document.createElement('span');
                    badge.className = 'notification-badge';
                    badge.style.cssText = 'background: #ff4444; color: white; border-radius: 50%; width: 8px; height: 8px; display: inline-block; margin-left: 5px;';
                    peerName.appendChild(badge);
                }
            }
        });
    }
    
    clearPeerNotificationBadge(peerUsername) {
        const peerList = this.elements.peerList;
        if (!peerList) return;
        
        const peerItems = peerList.querySelectorAll('.peer');
        peerItems.forEach(li => {
            const peerName = li.querySelector('.peer-name');
            if (peerName && peerName.textContent === peerUsername) {
                const badge = li.querySelector('.notification-badge');
                if (badge) {
                    badge.remove();
                }
            }
        });
    }
    
    clearLogsNotificationBadge() {
        const logsChannel = document.querySelector('.channel[data-channel="logs"]');
        if (logsChannel) {
            const badge = logsChannel.querySelector('.notification-badge');
            if (badge) {
                badge.remove();
            }
        }
    }
    
    switchChatContext(newContext) {
        // Clear display
        const messageContainer = this.elements.messageContainer;
        if (!messageContainer) return;
        
        messageContainer.innerHTML = '';
        
        // Clear logs notification badge if switching to logs
        if (newContext === 'logs') {
            this.clearLogsNotificationBadge();
        }
        
        // Load messages for new context
        if (this.messagesByContext[newContext]) {
            this.messagesByContext[newContext].forEach(msg => {
                if (msg.element) {
                    messageContainer.appendChild(msg.element);
                }
            });
            messageContainer.scrollTop = messageContainer.scrollHeight;
        }
        
        // Only add welcome message in logs channel
        if (newContext === 'logs') {
            if (!this.messagesByContext[newContext] || this.messagesByContext[newContext].length === 0) {
                this.addLogMessage('System logs and notifications will appear here');
            }
        }
        // No welcome messages for general or private chats
    }
    
    clearChat() {
        this.clearChatSilently();
        this.addLogMessage('Chat cleared in current context');
    }
    
    clearChatSilently() {
        // Clear current context only
        const currentContext = this.currentPrivateChat ? `private_${this.currentPrivateChat}` : 'general';
        
        if (this.messagesByContext[currentContext]) {
            this.messagesByContext[currentContext] = [];
        }
        
        if (this.elements.messageContainer) {
            this.elements.messageContainer.innerHTML = '';
        }
    }
    
    async getChannelMessages() {
        // Skip in WebRTC mode (only P2P direct messages)
        if (this.mode === 'webrtc') {
            console.log('[WebRTC] Skipping channel message fetch - P2P mode only');
            return;
        }
        
        try {
            const response = await this.makeRequest('GET', '/get-messages');
            
            if (response.status === 'success' && response.messages) {
                response.messages.forEach(msg => {
                    if (msg.type !== 'private') {
                        if (msg.type === 'system' && msg.from === 'System') {
                            const msgText = msg.message.toLowerCase();
                            if (msgText.includes('joined') || msgText.includes('offline')) {
                                setTimeout(() => this.refreshPeers(), 1000);
                            }
                        }
                        
                        const type = msg.from === this.currentUser ? 'own' : 
                                   msg.from === 'System' ? 'system' : 'other';
                        this.addMessage(msg.from, msg.message, type, msg.timestamp, false);
                    }
                });
            }
        } catch (error) {
            console.error('Get channel messages error:', error);
        }
    }
    
    async getPrivateMessages(peerId) {
        // Skip in WebRTC mode (messages come via data channel)
        if (this.mode === 'webrtc') {
            console.log('[WebRTC] Skipping private message fetch - using data channel');
            return;
        }
        
        try {
            const response = await this.makeRequest('POST', '/get-private-messages', {
                peer_id: this.currentUser,
                with_peer: peerId
            });
            
            if (response.status === 'success' && response.messages) {
                response.messages.forEach(msg => {
                    const type = msg.from === this.currentUser ? 'own' : 'other';
                    this.addMessage(msg.from, msg.message, type, msg.timestamp, false);
                });
            }
        } catch (error) {
            console.error('Get private messages error:', error);
        }
    }
    
    async checkAllPrivateMessages() {
        if (!this.isLoggedIn || !this.currentUser) return;
        
        try {
            const otherPeers = this.peers.filter(peer => peer.peer_id !== this.currentUser);
            
            for (const peer of otherPeers) {
                if (peer.peer_id !== this.currentPrivateChat) {
                    const response = await this.makeRequest('POST', '/get-private-messages', {
                        peer_id: this.currentUser,
                        with_peer: peer.peer_id,
                        limit: 1
                    });
                    
                    if (response.status === 'success' && response.messages && response.messages.length > 0) {
                        const latestMsg = response.messages[response.messages.length - 1];
                        
                        const lastKnown = this.lastPrivateMessageCheck[peer.peer_id];
                        
                        if (!lastKnown || latestMsg.timestamp !== lastKnown) {
                            if (latestMsg.from !== this.currentUser) {
                                this.showPrivateMessageNotification(peer.peer_id, latestMsg.message);
                            }
                            this.lastPrivateMessageCheck[peer.peer_id] = latestMsg.timestamp;
                        }
                    }
                }
            }
        } catch (error) {
            console.error('Check private messages error:', error);
        }
    }
    
    showPrivateMessageNotification(fromPeer, messagePreview) {
        const preview = messagePreview.length > 30 ? messagePreview.substring(0, 30) + '...' : messagePreview;
        const notification = document.createElement('div');
        notification.className = 'private-msg-notification';
        notification.innerHTML = `
            <strong>New message from ${this.escapeHtml(fromPeer)}</strong><br>
            ${this.escapeHtml(preview)}
        `;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #2196f3;
            color: white;
            padding: 15px 20px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            z-index: 9999;
            cursor: pointer;
            animation: slideIn 0.3s ease;
        `;
        
        notification.addEventListener('click', () => {
            this.selectPeerForDirectMessage(fromPeer);
            notification.remove();
        });
        
        document.body.appendChild(notification);
        
        setTimeout(() => {
            notification.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => notification.remove(), 300);
        }, 5000);
        
        this.updatePeerList();
    }
    
    showChatSection() {
        this.elements.loginSection.style.display = 'none';
        this.elements.chatSection.style.display = 'flex';
        this.elements.currentUser.textContent = this.currentUser;
        this.elements.logoutBtn.style.display = 'block';
    }
    
    showLoginSection() {
        this.elements.loginSection.style.display = 'flex';
        this.elements.chatSection.style.display = 'none';
        this.elements.logoutBtn.style.display = 'none';
    }
    
    handleLogout() {
        return new Promise(async (resolve) => {
            // Close all WebRTC connections
            this.closeAllWebRTCConnections();
            this.stopWebRTCPolling();
            
            // Disconnect WebSocket
            if (this.ws) {
                this.ws.close();
                this.ws = null;
            }
            
            // Clear ALL intervals
            if (this.backendCheckInterval) {
                clearInterval(this.backendCheckInterval);
                this.backendCheckInterval = null;
            }
            
            if (this.periodicUpdateInterval) {
                clearInterval(this.periodicUpdateInterval);
                this.periodicUpdateInterval = null;
            }
            
            this.stopHeartbeat();
            
            this.isLoggedIn = false;
            this.currentUser = null;
            this.currentPrivateChat = null;
            this.peers = [];
            this.messages = [];
            this.messagesByContext = {}; // Clear all message history
            this.lastPrivateMessageCheck = {};
            this.wsReconnectAttempts = 0;
            
            this.showLoginSection();
            this.updateConnectionStatus('disconnected');
            this.clearForm();
            
            // Reset to selected mode
            if (this.elements.modeSelect) {
                this.elements.modeSelect.value = 'websocket';
                this.mode = 'websocket';
            }
            this.updateModeIndicator();
            
            resolve();
        });
    }
    
    async removePeerFromServer() {
        try {
            console.log(`🔴 Removing peer: ${this.currentUser}`);
            const response = await this.makeRequest('POST', '/peer-offline', {
                peer_id: this.currentUser
            });
            console.log('✅ Peer removal response:', response);
            
            await new Promise(resolve => setTimeout(resolve, 100));
            
        } catch (error) {
            console.error('❌ Failed to remove peer:', error);
        }
    }
    
    clearForm() {
        this.elements.username.value = '';
        this.elements.password.value = '';
        this.elements.messageInput.value = '';
        if (this.elements.loginError) {
            this.elements.loginError.textContent = '';
        }
    }
    
    updateConnectionStatus(status) {
        const statusElement = this.elements.connectionStatus;
        if(statusElement) {
            const statusMap = {
                'connected': 'Connected',
                'connected-websocket': '🌐 WebSocket Connected',
                'connected-webrtc': '🔗 WebRTC Connected',
                'webrtc-offline': '🔗 WebRTC Mode (Offline)',
                'connecting': 'Connecting...',
                'disconnected': 'Disconnected',
                'error': '❌ Error'
            };
            statusElement.textContent = statusMap[status] || status.charAt(0).toUpperCase() + status.slice(1);
            statusElement.className = status;
        }
    }
    
    updateMessageStatus(message) {
        const statusElement = this.elements.messageStatus;
        if(!statusElement) return;
        statusElement.textContent = message;
        setTimeout(() => { statusElement.textContent = ''; }, 3000);
    }
    
    showError(elementId, message) {
        const errorElement = document.getElementById(elementId);
        if(errorElement) {
            errorElement.textContent = message;
            setTimeout(() => { errorElement.textContent = ''; }, 5000);
        }
    }
    
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    async makeRequest(method, endpoint, data = null) {
        const url = this.trackerUrl + endpoint;
        const options = {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            // Add timeout for polling requests to avoid hanging
            signal: AbortSignal.timeout(5000) // 5 second timeout
        };
        if (data && method !== 'GET') options.body = JSON.stringify(data);
        const response = await fetch(url, options);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    }

    startPeriodicUpdates() {
        // Only create one interval
        if (this.periodicUpdateInterval) return;
        
        this.periodicUpdateInterval = setInterval(() => {
            if (this.isLoggedIn) {
                // Only update UI to show WebRTC connection status
                // No need to refresh peers - WebSocket will broadcast changes
                if (this.webrtcConnections.size > 0) {
                    this.updatePeerList();
                }
            }
        }, 5000);
    }
}

// Add CSS animations
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(400px); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(400px); opacity: 0; }
    }
    .msg-pending {
        opacity: 0.6;
    }
    .peer.active-chat {
        background-color: #e3f2fd;
        border-left: 3px solid #2196f3;
    }
`;
document.head.appendChild(style);

document.addEventListener('DOMContentLoaded', () => {
    window.chatApp = new ChatApp();
});
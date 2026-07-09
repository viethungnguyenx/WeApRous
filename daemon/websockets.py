#
# Copyright (C) 2025 pdnguyen of HCMC University of Technology VNU-HCM.
# All rights reserved.
# This file is part of the CO3093/CO3094 course.
#
# WeApRous release - WebSocket Server for Real-time P2P Chat
#

"""
daemon.websocket_server
~~~~~~~~~~~~~~~~~

WebSocket server for real-time peer-to-peer messaging.
Provides signaling and message relay for chat clients.
"""

import asyncio
import websockets
import json
import time
from datetime import datetime


class WebSocketChatServer:
    """
    WebSocket server for real-time chat with P2P signaling.
    
    Maintains active WebSocket connections and facilitates
    peer-to-peer message delivery and signaling.
    """
    
    def __init__(self):
        """Initialize WebSocket server."""
        self.clients = {}  # {username: websocket}
        self.peer_info = {}  # {username: {ip, port, timestamp}}
        self.signal_queue = {}  # {username: [signals]} - queue for offline peers
        self.message_count = 0
        print("[WebSocket] Server initialized with message queuing")
    
    async def register(self, websocket, username):
        """
        Register a client WebSocket connection.
        
        :param websocket: WebSocket connection
        :param username: Client username
        """
        self.clients[username] = websocket
        self.peer_info[username] = {
            'username': username,
            'timestamp': time.time()
        }
        print(f"[WebSocket] {username} connected (Total: {len(self.clients)})")
        
        # Deliver queued signals if any
        if username in self.signal_queue and self.signal_queue[username]:
            queued = self.signal_queue[username]
            print(f"[WebSocket] Delivering {len(queued)} queued signals to {username}")
            for signal_data in queued:
                try:
                    await websocket.send(json.dumps(signal_data))
                except Exception as e:
                    print(f"[WebSocket] Failed to deliver queued signal: {e}")
            # Clear queue
            self.signal_queue[username] = []
        
        # Broadcast peer list update
        await self.broadcast_peer_list()
    
    async def unregister(self, websocket, username):
        """
        Unregister a client when they disconnect.
        
        :param websocket: WebSocket connection
        :param username: Client username
        """
        if username in self.clients:
            del self.clients[username]
        if username in self.peer_info:
            del self.peer_info[username]
        
        print(f"[WebSocket] {username} disconnected (Remaining: {len(self.clients)})")
        
        # Broadcast peer list update
        await self.broadcast_peer_list()
    
    async def broadcast_peer_list(self):
        """
        Broadcast updated peer list to all connected clients.
        """
        peer_list = [
            {'username': username, 'online': True}
            for username in self.clients.keys()
        ]
        
        message = {
            'type': 'peer_list',
            'peers': peer_list,
            'count': len(peer_list)
        }
        
        # Send to all connected clients
        if self.clients:
            await asyncio.gather(
                *[client.send(json.dumps(message)) 
                  for client in self.clients.values()],
                return_exceptions=True
            )
    
    async def send_direct_message(self, from_user, to_user, message):
        """
        Send direct message from one peer to another.
        
        :param from_user: Sender username
        :param to_user: Recipient username
        :param message: Message content
        """
        if to_user in self.clients:
            recipient_ws = self.clients[to_user]
            
            msg = {
                'type': 'direct_message',
                'from': from_user,
                'to': to_user,
                'message': message,
                'timestamp': time.time()
            }
            
            try:
                await recipient_ws.send(json.dumps(msg))
                print(f"[WebSocket] Message delivered: {from_user} → {to_user}")
                return True
            except Exception as e:
                print(f"[WebSocket] Failed to send to {to_user}: {e}")
                return False
        else:
            print(f"[WebSocket] {to_user} not online")
            return False
    
    async def broadcast_message(self, from_user, message):
        """
        Broadcast message to all connected peers EXCEPT the sender.
        
        :param from_user: Sender username
        :param message: Message content
        """
        msg = {
            'type': 'broadcast_message',
            'from': from_user,
            'message': message,
            'timestamp': time.time()
        }
        
        # Send to ALL clients EXCEPT sender (sender already displayed it)
        recipients = [ws for username, ws in self.clients.items() if username != from_user]
        
        if recipients:
            await asyncio.gather(
                *[client.send(json.dumps(msg)) for client in recipients],
                return_exceptions=True
            )
            print(f"[WebSocket] Broadcast from {from_user} to {len(recipients)} peers (excluding sender)")
    
    async def handle_client(self, websocket):
        """
        Handle incoming WebSocket connection and messages.
        
        :param websocket: WebSocket connection
        """
        username = None
        
        try:
            async for message in websocket:
                data = json.loads(message)
                msg_type = data.get('type')
                
                print(f"[WebSocket] Received: {msg_type} from {username or 'unknown'}")
                
                if msg_type == 'register':
                    # Client registration
                    username = data.get('username')
                    await self.register(websocket, username)
                    
                    # Send confirmation
                    await websocket.send(json.dumps({
                        'type': 'registered',
                        'username': username,
                        'status': 'success'
                    }))
                
                elif msg_type == 'direct_message':
                    # Direct message to specific peer
                    from_user = data.get('from')
                    to_user = data.get('to')
                    message = data.get('message')
                    
                    success = await self.send_direct_message(from_user, to_user, message)
                    
                    # Send delivery confirmation to sender
                    await websocket.send(json.dumps({
                        'type': 'message_sent',
                        'to': to_user,
                        'delivered': success
                    }))
                
                elif msg_type == 'broadcast':
                    # Broadcast to all peers
                    from_user = data.get('from')
                    message = data.get('message')
                    
                    await self.broadcast_message(from_user, message)
                    
                    # Send confirmation
                    await websocket.send(json.dumps({
                        'type': 'broadcast_sent',
                        'status': 'success'
                    }))
                
                elif msg_type == 'get_peers':
                    # Request peer list
                    await self.broadcast_peer_list()
                
                elif msg_type == 'typing':
                    # Typing indicator
                    to_user = data.get('to')
                    if to_user in self.clients:
                        await self.clients[to_user].send(json.dumps({
                            'type': 'typing',
                            'from': data.get('from')
                        }))
                
                elif msg_type == 'webrtc_signal':
                    # WebRTC signaling: relay SDP offer/answer or ICE candidates
                    from_user = data.get('from')
                    to_user = data.get('to')
                    signal_data = data.get('signal')
                    
                    signal_msg = {
                        'type': 'webrtc_signal',
                        'from': from_user,
                        'to': to_user,
                        'signal': signal_data
                    }
                    
                    if to_user in self.clients:
                        # Peer is online, send immediately
                        try:
                            await self.clients[to_user].send(json.dumps(signal_msg))
                            print(f"[WebRTC] Signal relayed: {from_user} → {to_user} (type: {signal_data.get('type', 'unknown')})")
                        except Exception as e:
                            print(f"[WebRTC] Failed to send signal: {e}")
                            # Queue for later delivery
                            if to_user not in self.signal_queue:
                                self.signal_queue[to_user] = []
                            self.signal_queue[to_user].append(signal_msg)
                            print(f"[WebRTC] Signal queued for {to_user}")
                    else:
                        # Peer is offline, queue the signal
                        if to_user not in self.signal_queue:
                            self.signal_queue[to_user] = []
                        self.signal_queue[to_user].append(signal_msg)
                        print(f"[WebRTC] Signal queued for offline peer {to_user} (queue: {len(self.signal_queue[to_user])})")
                        
                        # Send error back to sender (optional - don't block)
                        # await websocket.send(json.dumps({
                        #     'type': 'webrtc_info',
                        #     'message': f'Signal queued for {to_user} (offline)',
                        #     'to': to_user
                        # }))
        
        except websockets.exceptions.ConnectionClosed:
            print(f"[WebSocket] Connection closed for {username}")
        
        except Exception as e:
            print(f"[WebSocket] Error: {e}")
        
        finally:
            # Cleanup on disconnect
            if username:
                await self.unregister(websocket, username)
    
    async def start(self, host='0.0.0.0', port=8765):
        """
        Start the WebSocket server.
        
        :param host: Host address to bind
        :param port: Port number to listen on
        """
        print("="*60)
        print(" WeApRous WebSocket Server")
        print("="*60)
        print(f" Host: {host}")
        print(f" Port: {port}")
        print("="*60)
        print()
        
        async with websockets.serve(self.handle_client, host, port):
            print(f"[WebSocket] Server listening on ws://{host}:{port}")
            await asyncio.Future()  # Run forever


def create_websocket_server(host='0.0.0.0', port=8765):
    """
    Create and start WebSocket server.
    
    :param host: Host address
    :param port: Port number
    """
    server = WebSocketChatServer()
    asyncio.run(server.start(host, port))


if __name__ == "__main__":
    # Test WebSocket server
    create_websocket_server('0.0.0.0', 8765)

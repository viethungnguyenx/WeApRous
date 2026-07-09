import json
import socket
import argparse
import threading
import time
from datetime import datetime

from daemon.weaprous import WeApRous

PORT = 8001

active_peers = {}
channels = {}
private_messages = {}
peer_connections = {}
app = WeApRous()

@app.route('/login', methods=['POST'])
def chat_login(headers="guest", body="anonymous"):
    try:
        data = json.loads(body or "{}")
        username = data.get("username", "anonymous")
        password = data.get("password", "")

        print(f"[ChatApp] Login attempt: {username}")

        status = "success" if username and password else "error"
        message = "Login successful" if status == "success" else "Invalid credentials"

        response = {
            "status": status,
            "message": message
        }

        if status == "success":
            response.update({
                "user_id": username,
                "timestamp": datetime.now().isoformat()
            })

        return json.dumps(response)

    except Exception as e:
        print(f"[ChatApp] Login error: {e}")
        return json.dumps({"status": "error", "message": "Login failed"})

@app.route('/submit-info', methods=['POST'])
def submit_peer_info(headers="guest", body="anonymous"):
    try:
        data = json.loads(body or "{}")
        peer_id, peer_ip, peer_port = data.get("peer_id"), data.get("ip"), data.get("port")

        if peer_id and peer_ip and peer_port:
            # Kiểm tra peer mới hay cũ
            is_new_peer = peer_id not in active_peers
            
            active_peers[peer_id] = {
                "ip": peer_ip,
                "port": peer_port,
                "last_seen": time.time()
            }
            print(f"[ChatApp] Peer registered: {peer_id} at {peer_ip}:{peer_port}")
            
            # 🆕 Nếu là peer mới, broadcast thông báo
            if is_new_peer:
                system_message = {
                    "from": "System",
                    "message": f"{peer_id} has joined",
                    "timestamp": datetime.now().isoformat(),
                    "type": "system"
                }
                channels.setdefault("general", {"members": [], "messages": []})
                channels["general"]["messages"].append(system_message)
            
            response = {"status": "success", "message": "Peer registered successfully", "peer_id": peer_id}
        else:
            response = {"status": "error", "message": "Missing peer information"}

        return json.dumps(response)

    except Exception as e:
        print(f"[ChatApp] Submit info error: {e}")
        return json.dumps({"status": "error", "message": "Registration failed"})

@app.route('/heartbeat', methods=['POST'])
def heartbeat(headers="guest", body="anonymous"):
    """🆕 Endpoint để peer gửi heartbeat, giữ cho peer không bị xóa"""
    try:
        data = json.loads(body or "{}")
        peer_id = data.get("peer_id")

        if peer_id and peer_id in active_peers:
            # Cập nhật last_seen
            active_peers[peer_id]["last_seen"] = time.time()
            return json.dumps({
                "status": "success",
                "message": "Heartbeat received",
                "peer_id": peer_id
            })
        else:
            return json.dumps({
                "status": "error",
                "message": "Peer not found"
            })

    except Exception as e:
        print(f"[ChatApp] Heartbeat error: {e}")
        return json.dumps({"status": "error", "message": "Heartbeat failed"})

@app.route('/peer-offline', methods=['POST'])
def peer_offline(headers="guest", body="anonymous"):
    """🆕 Endpoint để xóa peer khi user đóng trình duyệt"""
    try:
        data = json.loads(body or "{}")
        peer_id = data.get("peer_id")

        if peer_id and peer_id in active_peers:
            del active_peers[peer_id]
            print(f"[ChatApp] ✅ Peer went offline and REMOVED: {peer_id}")
            
            # 🆕 Broadcast thông báo peer offline
            system_message = {
                "from": "System",
                "message": f"{peer_id} has gone offline",
                "timestamp": datetime.now().isoformat(),
                "type": "system"
            }
            channels.setdefault("general", {"members": [], "messages": []})
            channels["general"]["messages"].append(system_message)
            
            return json.dumps({
                "status": "success",
                "message": "Peer removed",
                "peer_id": peer_id,
                "remaining_peers": len(active_peers)  # Debug info
            })
        elif peer_id:
            print(f"[ChatApp] ⚠️ Peer not found in active list: {peer_id}")
            return json.dumps({
                "status": "warning",
                "message": "Peer was already removed or never existed",
                "peer_id": peer_id
            })
        else:
            print(f"[ChatApp] ❌ No peer_id provided")
            return json.dumps({
                "status": "error",
                "message": "Peer ID missing"
            })

    except Exception as e:
        print(f"[ChatApp] Peer offline error: {e}")
        return json.dumps({"status": "error", "message": "Failed to remove peer"})

@app.route('/get-list', methods=['GET'])
def get_peer_list(headers="guest", body="anonymous"):
    try:
        current_time = time.time()

        # Xóa các peer hết hạn
        expired_peers = [pid for pid, info in active_peers.items() if current_time - info['last_seen'] > 300]
        for pid in expired_peers:
            del active_peers[pid]
            print(f"[ChatApp] Removed expired peer: {pid}")

        # Tạo danh sách peer hiện tại
        peers_list = [{"peer_id": pid, "ip": info["ip"], "port": info["port"]} 
                      for pid, info in active_peers.items()]

        print(f"[ChatApp] 📊 Current active peers: {[p['peer_id'] for p in peers_list]}")
        response = {"status": "success", "peers": peers_list, "count": len(peers_list)}
        return json.dumps(response)

    except Exception as e:
        print(f"[ChatApp] Get list error: {e}")
        return json.dumps({"status": "error", "message": "Failed to get peer list"})


@app.route('/connect-peer', methods=['POST'])
def connect_peer(headers="guest", body="anonymous"):
    try:
        data = json.loads(body or "{}")
        from_peer, to_peer = data.get("from_peer"), data.get("to_peer")

        if from_peer and to_peer and to_peer in active_peers:
            target_info = active_peers[to_peer]
            response = {
                "status": "success",
                "target_peer": {"peer_id": to_peer, "ip": target_info["ip"], "port": target_info["port"]}
            }
            print(f"[ChatApp] Connection info provided: {from_peer} -> {to_peer}")
        else:
            response = {"status": "error", "message": "Peer not found or offline"}

        return json.dumps(response)

    except Exception as e:
        print(f"[ChatApp] Connect peer error: {e}")
        return json.dumps({"status": "error", "message": "Connection failed"})

@app.route('/broadcast-peer', methods=['POST'])
def broadcast_peer(headers="guest", body="anonymous"):
    try:
        data = json.loads(body or "{}")
        from_peer, message = data.get("from_peer"), data.get("message")
        channel = data.get("channel", "general")

        if not (from_peer and message):
            return json.dumps({"status": "error", "message": "Missing message data"})

        # Tạo kênh nếu chưa tồn tại
        channels.setdefault(channel, {"members": [], "messages": []})

        # Tạo và lưu tin nhắn
        message_data = {
            "from": from_peer,
            "message": message,
            "timestamp": datetime.now().isoformat(),
            "channel": channel,
            "type": "broadcast"  # 🆕 Đánh dấu là tin nhắn broadcast
        }
        channels[channel]["messages"].append(message_data)

        # Thêm người gửi vào members nếu chưa có
        if from_peer not in channels[channel]["members"]:
            channels[channel]["members"].append(from_peer)

        print(f"[ChatApp] Broadcast message from {from_peer} in channel {channel}: {message}")

        response = {
            "status": "success",
            "message": "Message broadcasted",
            "recipients": len(active_peers) - 1  # Exclude sender
        }
        return json.dumps(response)

    except Exception as e:
        print(f"[ChatApp] Broadcast error: {e}")
        return json.dumps({"status": "error", "message": "Broadcast failed"})

@app.route('/send-peer', methods=['POST'])
def send_peer(headers="guest", body="anonymous"):
    try:
        data = json.loads(body or "{}")
        from_peer, to_peer, message = data.get("from_peer"), data.get("to_peer"), data.get("message")

        if from_peer and to_peer and message and to_peer in active_peers:
            message_data = {
                "from": from_peer,
                "to": to_peer,
                "message": message,
                "timestamp": datetime.now().isoformat(),
                "type": "private"
            }

            print(f"[ChatApp] Direct message from {from_peer} to {to_peer}: {message}")

            # 🆕 LƯU TIN NHẮN RIÊNG TƯ - CHỈ NGƯỜI GỬI VÀ NGƯỜI NHẬN THẤY
            # Tạo key duy nhất cho cuộc hội thoại (sort để đảm bảo consistency)
            conversation_key = tuple(sorted([from_peer, to_peer]))
            
            if conversation_key not in private_messages:
                private_messages[conversation_key] = []
            
            private_messages[conversation_key].append(message_data)

            return json.dumps({
                "status": "success",
                "message": "Message sent",
                "data": message_data
            })

        return json.dumps({"status": "error", "message": "Invalid message or peer not found"})

    except Exception as e:
        print(f"[ChatApp] Send peer error: {e}")
        return json.dumps({"status": "error", "message": "Send failed"})

@app.route('/get-messages', methods=['GET'])
def get_messages(headers="guest", body="anonymous"):
    try:
        # 🆕 Thêm tham số để lấy tin nhắn riêng tư
        # Frontend cần gửi: ?peer_id=xxx hoặc ?peer_id=xxx&with_peer=yyy
        import urllib.parse
        
        # Parse query parameters from headers nếu có
        peer_id = None
        with_peer = None
        
        # Giả sử headers có thể chứa query string hoặc body có thể có params
        # Nếu không có cách parse query, frontend có thể gửi qua POST body
        try:
            data = json.loads(body or "{}")
            peer_id = data.get("peer_id")
            with_peer = data.get("with_peer")
        except:
            pass

        # Nếu có with_peer, lấy tin nhắn riêng tư
        if peer_id and with_peer:
            conversation_key = tuple(sorted([peer_id, with_peer]))
            messages = private_messages.get(conversation_key, [])
            
            return json.dumps({
                "status": "success",
                "type": "private",
                "messages": messages[-50:],  # Limit 50 tin nhắn gần nhất
                "count": len(messages)
            })
        
        # Mặc định: lấy tin nhắn channel general
        channel = "general"
        limit = 50

        # Lấy danh sách tin nhắn PUBLIC (broadcast only)
        all_messages = channels.get(channel, {}).get("messages", [])
        
        # 🆕 Lọc CHỈ lấy tin nhắn broadcast, không lấy private
        public_messages = [
            msg for msg in all_messages 
            if msg.get("type") != "private"
        ][-limit:]

        return json.dumps({
            "status": "success",
            "channel": channel,
            "type": "public",
            "messages": public_messages,
            "count": len(public_messages)
        })

    except Exception as e:
        print(f"[ChatApp] Get messages error: {e}")
        return json.dumps({
            "status": "error",
            "message": "Failed to get messages"
        })


@app.route('/get-private-messages', methods=['POST'])
def get_private_messages(headers="guest", body="anonymous"):
    """🆕 Endpoint riêng để lấy tin nhắn private"""
    try:
        data = json.loads(body or "{}")
        peer_id = data.get("peer_id")
        with_peer = data.get("with_peer")
        limit = data.get("limit", 50)

        if not (peer_id and with_peer):
            return json.dumps({
                "status": "error",
                "message": "Missing peer_id or with_peer"
            })

        conversation_key = tuple(sorted([peer_id, with_peer]))
        messages = private_messages.get(conversation_key, [])[-limit:]

        return json.dumps({
            "status": "success",
            "peer_id": peer_id,
            "with_peer": with_peer,
            "messages": messages,
            "count": len(messages)
        })

    except Exception as e:
        print(f"[ChatApp] Get private messages error: {e}")
        return json.dumps({
            "status": "error",
            "message": "Failed to get private messages"
        })


@app.route('/channels', methods=['GET'])
def get_channels(headers="guest", body="anonymous"):
    try:
        channel_list = [
            {
                "channel_id": cid,
                "members": len(info["members"]),
                "messages": len(info["messages"])
            }
            for cid, info in channels.items()
        ]

        response = {"status": "success", "channels": channel_list, "count": len(channel_list)}
        return json.dumps(response)

    except Exception as e:
        print(f"[ChatApp] Get channels error: {e}")
        return json.dumps({"status": "error", "message": "Failed to get channels"})


@app.route('/webrtc-signal', methods=['POST'])
def webrtc_signal(headers="guest", body="anonymous"):
    """🆕 Endpoint để relay WebRTC signaling (SDP/ICE) giữa các peers"""
    try:
        data = json.loads(body or "{}")
        from_peer = data.get("from_peer")
        to_peer = data.get("to_peer")
        signal = data.get("signal")

        if not (from_peer and to_peer and signal):
            return json.dumps({
                "status": "error",
                "message": "Missing required fields"
            })

        # Kiểm tra peer đích có online không
        if to_peer not in active_peers:
            return json.dumps({
                "status": "error",
                "message": f"Peer {to_peer} is not online"
            })

        # Lưu signal để peer đích lấy (polling mechanism)
        signal_key = f"{from_peer}_{to_peer}"
        if signal_key not in peer_connections:
            peer_connections[signal_key] = []
        
        peer_connections[signal_key].append({
            "from": from_peer,
            "to": to_peer,
            "signal": signal,
            "timestamp": datetime.now().isoformat()
        })

        print(f"[WebRTC] Signal stored: {from_peer} → {to_peer} (type: {signal.get('type', 'unknown')})")

        return json.dumps({
            "status": "success",
            "message": "Signal relayed",
            "from": from_peer,
            "to": to_peer
        })

    except Exception as e:
        print(f"[ChatApp] WebRTC signal error: {e}")
        return json.dumps({"status": "error", "message": "Signal failed"})


@app.route('/webrtc-poll', methods=['POST'])
def webrtc_poll(headers="guest", body="anonymous"):
    """🆕 Endpoint để peer poll các signal đang chờ"""
    try:
        data = json.loads(body or "{}")
        peer_id = data.get("peer_id")

        if not peer_id:
            return json.dumps({
                "status": "error",
                "message": "Missing peer_id"
            })

        # Tìm tất cả signals gửi đến peer này
        signals = []
        keys_to_remove = []

        for key, signal_list in list(peer_connections.items()):
            # key format: "from_peer_to_peer"
            if f"_{peer_id}" in key:
                signals.extend(signal_list)
                keys_to_remove.append(key)

        # Xóa signals đã lấy
        for key in keys_to_remove:
            del peer_connections[key]

        return json.dumps({
            "status": "success",
            "signals": signals,
            "count": len(signals)
        })

    except Exception as e:
        print(f"[ChatApp] WebRTC poll error: {e}")
        return json.dumps({"status": "error", "message": "Poll failed"})


def broadcast_system_message(message):
    """Helper function to broadcast system messages"""
    message_data = {
        "from": "System",
        "message": message,
        "timestamp": datetime.now().isoformat(),
        "type": "system"
    }
    
    # Add to general channel
    channels.setdefault("general", {"members": [], "messages": []})
    channels["general"]["messages"].append(message_data)
    print(f"[System] {message}")


def cleanup_peers():
    while True:
        try:
            current_time = time.time()
            expired_peers = [pid for pid, info in active_peers.items() if current_time - info['last_seen'] > 300]

            for pid in expired_peers:
                del active_peers[pid]
                print(f"[ChatApp] Cleaned up expired peer: {pid}")

            time.sleep(60)  # Check every minute
        except Exception as e:
            print(f"[ChatApp] Cleanup error: {e}")
            time.sleep(60)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog='Chat Application', description='', epilog='Chat Application deamon')
    parser.add_argument('--server-ip', default='0.0.0.0')
    parser.add_argument('--server-port', type=int, default=PORT)
 
    args = parser.parse_args()
    ip = args.server_ip
    port = args.server_port

    cleanup_thread = threading.Thread(target=cleanup_peers)
    cleanup_thread.daemon = True
    cleanup_thread.start()

    app.prepare_address(ip, port)
    app.run()
#
# Copyright (C) 2025 pdnguyen of HCMC University of Technology VNU-HCM.
# All rights reserved.
# This file is part of the CO3093/CO3094 course.
#
# WeApRous release - WebSocket Server Launcher
#

"""
start_websocket
~~~~~~~~~~~~~~~~~

Entry point for launching the WebSocket server for real-time P2P chat.
"""

import argparse
from daemon.websockets import create_websocket_server

# Default WebSocket port
WS_PORT = 8765

if __name__ == "__main__":
    """
    Entry point for launching the WebSocket server.
    
    Parses command-line arguments and starts the WebSocket server
    for real-time bidirectional communication.
    """
    
    parser = argparse.ArgumentParser(
        prog='WebSocket Server',
        description='Start the WebSocket server for real-time chat',
        epilog='WebSocket daemon for P2P chat application'
    )
    
    parser.add_argument(
        '--server-ip',
        type=str,
        default='0.0.0.0',
        help='IP address to bind the WebSocket server. Default is 0.0.0.0'
    )
    
    parser.add_argument(
        '--server-port',
        type=int,
        default=WS_PORT,
        help=f'Port number for WebSocket server. Default is {WS_PORT}'
    )
    
    args = parser.parse_args()
    
    print(f"Starting WebSocket server on {args.server_ip}:{args.server_port}")
    
    create_websocket_server(args.server_ip, args.server_port)

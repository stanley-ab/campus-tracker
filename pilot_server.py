"""WSGI entry point for the HTTPS campus pilot."""
from contextlib import closing
from email.message import Message
from http import HTTPStatus
from io import BytesIO
import os
import sqlite3

import app


class PilotRequest(app.TrackerRoutes):
    def __init__(self, env):
        self.path=env["PATH_INFO"]
        if env["QUERY_STRING"]: self.path+="?"+env["QUERY_STRING"]
        self.rfile=env["wsgi.input"]
        self.wfile=BytesIO()
        self.headers=Message()
        for key in ("CONTENT_TYPE","CONTENT_LENGTH","HTTP_COOKIE"):
            if env.get(key): self.headers[key.removeprefix("HTTP_").replace("_","-")]=env[key]
        self.response_headers=[]

    def send_response(self, status):
        self.status=f"{status} {HTTPStatus(status).phrase}"

    def send_header(self, name, value):
        self.response_headers.append((name,value))

    def end_headers(self):
        pass


def application(env,start_response):
    req=PilotRequest(env)
    if env["REQUEST_METHOD"]=="GET": req.do_GET()
    elif env["REQUEST_METHOD"]=="POST": req.do_POST()
    else: req.reply(405,{"error":"Use GET or POST."})
    start_response(req.status,req.response_headers)
    return [req.wfile.getvalue()]


if __name__=="__main__":
    from waitress import serve
    if not app.PILOT: raise SystemExit("Start the campus pilot with compose.pilot.yaml.")
    app.DATABASE.parent.mkdir(parents=True,exist_ok=True)
    with closing(sqlite3.connect(app.DATABASE)) as db: app.initialize(db)
    print("Workspace owner code:",app.ADMIN_CODE,flush=True)
    # One application thread serializes the small pilot's in-memory session changes.
    serve(application,host=os.environ.get("PLACEMENT_BIND_HOST","127.0.0.1"),port=8000,
          threads=1,max_request_body_size=2_000_000,channel_timeout=30)

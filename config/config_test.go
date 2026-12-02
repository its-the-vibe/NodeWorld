package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoad(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	data := []byte("simulation:\n  cycle_days: 28\n  days_per_sec: 2\nnodes:\n  - id: a\n    level: 3\n    meta:\n      x: 10\n  - id: b\nlinks:\n  - from: a\n    to: b\n    magnitude: 7\n    schedule_day: 28\n")
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}

	c, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}

	if c.Simulation.CycleDays != 28 || c.Nodes[0].Meta["x"] != 10 || c.Links[0].ScheduleDay != 28 {
		t.Fatalf("unexpected config: %+v", c)
	}
	c.Links[0].To = "missing"
	if err := c.Validate(); err == nil {
		t.Fatal("expected invalid link to be rejected")
	}
}

func TestRejectNonJSONMetadata(t *testing.T) {
	for _, tc := range []struct {
		name    string
		meta    string
		wantErr bool
	}{
		{"numeric key", "nested: {1: one}", true},
		{"numeric key in list", "nested: [{items: [{1: one}]}]", true},
		{"string keys in list", "nested: [{items: [{one: 1}]}]", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.yaml")
			if err := os.WriteFile(path, []byte("nodes:\n  - id: a\n    meta:\n      "+tc.meta+"\n"), 0600); err != nil {
				t.Fatal(err)
			}
			_, err := Load(path)
			if (err != nil) != tc.wantErr {
				t.Fatalf("Load() error = %v, wantErr %v", err, tc.wantErr)
			}
		})
	}
}

func TestLoadServer(t *testing.T) {
	dir := t.TempDir()
	c, err := LoadServer(filepath.Join(dir, "missing.yaml"))
	if err != nil || len(c.WebSocket.AllowedOrigins) != 0 {
		t.Fatalf("missing: %+v %v", c, err)
	}
	write := func(body string) string {
		p := filepath.Join(dir, "c.yaml")
		if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		return p
	}
	c, err = LoadServer(write("websocket:\n  listen_address: \"127.0.0.1:8080\"\n  allowed_origins:\n    - \"http://localhost:5173\"\n"))
	if err != nil || len(c.WebSocket.AllowedOrigins) != 1 {
		t.Fatalf("valid: %+v %v", c, err)
	}
	if c.WebSocket.ListenAddress != "127.0.0.1:8080" {
		t.Fatalf("listen address: %q", c.WebSocket.ListenAddress)
	}
	if _, err = LoadServer(write("")); err != nil {
		t.Fatalf("empty file: %v", err)
	}
	for _, address := range []string{"localhost", "localhost:", "127.0.0.1:8080 "} {
		if _, err := LoadServer(write("websocket:\n  listen_address: \"" + address + "\"\n")); err == nil {
			t.Errorf("listen address %q should be invalid", address)
		}
	}
	for _, o := range []string{"*", "localhost:5173", "ftp://x.com", "https://x.com/", "https://x.com/path", "nonsense", ""} {
		if _, err := LoadServer(write("websocket:\n  allowed_origins:\n    - \"" + o + "\"\n")); err == nil {
			t.Errorf("origin %q should be invalid", o)
		}
	}
}

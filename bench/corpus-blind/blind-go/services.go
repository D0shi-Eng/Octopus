package main

import (
	"os"
	"os/exec"
	"path/filepath"
)

var manuals = map[string]string{"intro": "README.md", "module": "go.mod"}

func resolveHost(host string) ([]byte, error) {
	return exec.Command("sh", "-c", "nslookup "+host).CombinedOutput()
}

func readAttachment(name string) ([]byte, error) {
	return os.ReadFile(filepath.Join("attachments", name))
}

func buildVersion() ([]byte, error) {
	return exec.Command("sh", "-c", "go version").Output()
}

func readManual(page string) ([]byte, error) {
	name, ok := manuals[page]
	if !ok { return nil, os.ErrNotExist }
	return os.ReadFile(name)
}

package kit_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	kit "go.naywee.com/ui-kit"
)

type brandManifest struct {
	Kit     string            `json:"kit"`
	Version string            `json:"version"`
	Files   map[string]string `json:"files"`
}

func readBrandManifest(t *testing.T) brandManifest {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("brand", "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	var m brandManifest
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatal(err)
	}
	if m.Version != "1.0.2" || len(m.Files) == 0 {
		t.Fatalf("manifest names kit version %q and %d files", m.Version, len(m.Files))
	}
	return m
}

// The manifest lists exactly the brand files, each with the SHA-256 of its bytes as the kit gave them.
func TestBrandManifestMatchesTheFiles(t *testing.T) {
	m := readBrandManifest(t)
	entries, err := os.ReadDir("brand")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if name := e.Name(); name != "README.md" && name != "manifest.json" {
			if _, ok := m.Files[name]; !ok {
				t.Errorf("brand/%s is not in the manifest", name)
			}
		}
	}
	for name, want := range m.Files {
		data, err := os.ReadFile(filepath.Join("brand", name))
		if err != nil {
			t.Errorf("manifest lists %s: %v", name, err)
			continue
		}
		if got := sha256.Sum256(data); hex.EncodeToString(got[:]) != want {
			t.Errorf("brand/%s: hash %x, manifest %s", name, got, want)
		}
	}
}

// Every brand file is served at kit.BrandFile with its content type and the bytes the manifest names.
func TestEveryBrandFileIsServedWithItsContentType(t *testing.T) {
	srv := httptest.NewServer(kit.Assets())
	defer srv.Close()
	types := map[string]string{".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json"}
	for name, hash := range readBrandManifest(t).Files {
		want, ok := types[filepath.Ext(name)]
		if !ok {
			t.Errorf("brand/%s has a kind of file the test does not know", name)
			continue
		}
		res, err := http.Get(srv.URL + kit.BrandFile(name))
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != http.StatusOK {
			t.Errorf("%s: status %d", kit.BrandFile(name), res.StatusCode)
			continue
		}
		if got := res.Header.Get("Content-Type"); !strings.HasPrefix(got, want) {
			t.Errorf("%s: content type %q, want %q", kit.BrandFile(name), got, want)
		}
		if got := sha256.Sum256(body); hex.EncodeToString(got[:]) != hash {
			t.Errorf("%s: served bytes differ from the manifest", kit.BrandFile(name))
		}
	}
}

func TestBrandFileIsUnderTheAssetsTheKitIsServedAt(t *testing.T) {
	for got, want := range map[string]string{
		kit.BrandFile("favicon.svg"):                                   "/ui-kit/brand/favicon.svg",
		kit.Page{}.BrandFile("favicon.svg"):                            "/ui-kit/brand/favicon.svg",
		kit.Page{Assets: "/static/kit"}.BrandFile("favicon.svg"):       "/static/kit/brand/favicon.svg",
		kit.Page{Assets: "/static/kit/"}.BrandFile("site.webmanifest"): "/static/kit/brand/site.webmanifest",
	} {
		if got != want {
			t.Errorf("BrandFile = %q, want %q", got, want)
		}
	}
}

// A path that climbs out of brand/ is refused, not served from where it lands.
func TestAssetsRefuseAPathThatClimbsOutOfItsFolder(t *testing.T) {
	for _, p := range []string{"/ui-kit/brand/../partials/basics.html", "/ui-kit/brand/../kit.go", "/ui-kit/css/../brand/favicon.svg", "/ui-kit/brand/"} {
		w := httptest.NewRecorder()
		kit.Assets().ServeHTTP(w, httptest.NewRequest(http.MethodGet, "http://example.test"+p, nil))
		if w.Code != http.StatusNotFound {
			t.Errorf("%s: status %d, want 404", p, w.Code)
		}
	}
}

func TestBrandHeadDrawsNayweeByDefaultAndAProductsOwnSet(t *testing.T) {
	head := func(p kit.Page) string {
		var b bytes.Buffer
		if err := kit.Render(&b, "ui/brand-head", p); err != nil {
			t.Fatal(err)
		}
		return b.String()
	}
	naywee := `<link rel="icon" href="/ui-kit/brand/favicon.ico" sizes="32x32">` + "\n" +
		`<link rel="icon" href="/ui-kit/brand/favicon.svg" type="image/svg+xml">` + "\n" +
		`<link rel="apple-touch-icon" href="/ui-kit/brand/apple-touch-icon.png">` + "\n" +
		`<link rel="manifest" href="/ui-kit/brand/site.webmanifest">`
	for name, p := range map[string]kit.Page{"default": {}, "a product without its own logo": {Brand: "kanban"}} {
		if got := head(p); got != naywee {
			t.Errorf("%s draws:\n%s\nwant:\n%s", name, got, naywee)
		}
	}
	designer := `<link rel="icon" href="/static/kit/brand/Naywee_Designer_AppIcon_32.png" sizes="32x32">` + "\n" +
		`<link rel="icon" href="/static/kit/brand/Naywee_Designer_Icon_Color.svg" type="image/svg+xml">` + "\n" +
		`<link rel="apple-touch-icon" href="/static/kit/brand/Naywee_Designer_AppIcon_180.png">`
	for _, brand := range []string{"designer", "Designer", "DESIGNER"} {
		if got := head(kit.Page{Brand: brand, Assets: "/static/kit"}); got != designer {
			t.Errorf("%s draws:\n%s\nwant:\n%s", brand, got, designer)
		}
	}
}

func TestShellDrawsTheBrandHead(t *testing.T) {
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/shell", kit.Page{Bar: kit.Bar{App: "x"}, Brand: "designer"}); err != nil {
		t.Fatal(err)
	}
	if want := `<script src="/ui-kit/js/kit.js"></script>` + "\n" + `<link rel="icon" href="/ui-kit/brand/Naywee_Designer_AppIcon_32.png" sizes="32x32">`; !strings.Contains(b.String(), want) {
		t.Errorf("shell lacks %q:\n%s", want, b.String())
	}
}

// Package gotest is the plugin for Go tests written with the standard
// testing package.
package gotest

import (
	_ "embed"
	"go/ast"
	"slices"
	"strings"
	"unicode"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/golang"
)

//go:embed defaults.yaml
var defaults []byte

// NewPlugin returns the plugin named gotest. Its reader lists a file's Test
// functions under a suite named after the package, with their t.Run subtests
// and the named cases of the tables they loop over. Methods of testify
// suites are not listed.
func NewPlugin() specs.Plugin {
	return specs.Plugin{Name: "gotest", Reader: reader{}, Defaults: defaults}
}

type reader struct{}

func (reader) ReadSuites(read specs.File) ([]specs.Suite, error) {
	source, err := golang.ParseSource(read.Path, read.Source)
	if err != nil {
		return nil, err
	}
	tests := specs.Suite{Name: source.Parsed.Name.Name}
	for _, declared := range source.Parsed.Decls {
		if function, isFunction := declared.(*ast.FuncDecl); isFunction && isTest(function) {
			named := specs.Suite{Name: function.Name.Name, Line: source.FindLineOf(function)}
			tests.Add(newTest(source, function).readSubtests(named, function.Body, nil))
		}
	}
	return []specs.Suite{tests}, nil
}

func isTest(function *ast.FuncDecl) bool {
	rest, isNamedTest := strings.CutPrefix(function.Name.Name, "Test")
	return isNamedTest && function.Recv == nil && !startsWithLower(rest)
}

func startsWithLower(text string) bool {
	return text != "" && unicode.IsLower([]rune(text)[0])
}

type test struct {
	golang.Source
	tables map[string]*ast.CompositeLit
}

func newTest(source golang.Source, function *ast.FuncDecl) test {
	created := test{source, map[string]*ast.CompositeLit{}}
	ast.Inspect(function.Body, func(node ast.Node) bool {
		switch declared := node.(type) {
		case *ast.AssignStmt:
			created.recordTables(declared.Lhs, declared.Rhs)
		case *ast.ValueSpec:
			var names []ast.Expr
			for _, name := range declared.Names {
				names = append(names, name)
			}
			created.recordTables(names, declared.Values)
		}
		return true
	})
	return created
}

func (t test) recordTables(names, values []ast.Expr) {
	for at := range min(len(names), len(values)) {
		name, isName := names[at].(*ast.Ident)
		table, isTable := values[at].(*ast.CompositeLit)
		if isName && isTable {
			t.tables[name.Name] = table
		}
	}
}

func (t test) readSubtests(read specs.Suite, body *ast.BlockStmt, loops []*ast.RangeStmt) specs.Suite {
	ast.Inspect(body, func(node ast.Node) bool {
		if loop, isLoop := node.(*ast.RangeStmt); isLoop {
			read.AddChildrenOf(t.readSubtests(specs.Suite{}, loop.Body, append(loops, loop)))
			return false
		}
		found, isSubtest := readSubtest(node)
		if isSubtest {
			for _, name := range t.listSubtestNames(found.name, loops) {
				read.Add(t.readSubtests(specs.Suite{Name: name, Line: t.FindLineOf(found.name)}, found.body, loops))
			}
		}
		return !isSubtest
	})
	return read
}

type subtest struct {
	name ast.Expr
	body *ast.BlockStmt
}

func readSubtest(node ast.Node) (subtest, bool) {
	call, isCall := node.(*ast.CallExpr)
	if !isCall || len(call.Args) != 2 {
		return subtest{}, false
	}
	method, isMethod := call.Fun.(*ast.SelectorExpr)
	function, isFunction := call.Args[1].(*ast.FuncLit)
	if !isMethod || method.Sel.Name != "Run" || !isFunction {
		return subtest{}, false
	}
	return subtest{name: call.Args[0], body: function.Body}, true
}

func (t test) listSubtestNames(name ast.Expr, loops []*ast.RangeStmt) []string {
	for _, loop := range loops {
		if names := t.listCaseNames(name, loop); len(names) > 0 {
			return names
		}
	}
	return []string{t.ReadName(name)}
}

func (t test) listCaseNames(name ast.Expr, loop *ast.RangeStmt) []string {
	table := t.findTable(loop.X)
	if field, isField := name.(*ast.SelectorExpr); isField && isSameName(field.X, loop.Value) {
		return t.listFieldOfCases(table, field.Sel.Name)
	}
	if isSameName(name, loop.Key) {
		return t.listKeysOfCases(table)
	}
	return nil
}

func (t test) findTable(looped ast.Expr) *ast.CompositeLit {
	if table, isTable := looped.(*ast.CompositeLit); isTable {
		return table
	}
	if name, isName := looped.(*ast.Ident); isName && t.tables[name.Name] != nil {
		return t.tables[name.Name]
	}
	return &ast.CompositeLit{}
}

func (t test) listKeysOfCases(table *ast.CompositeLit) []string {
	var names []string
	for _, each := range table.Elts {
		if keyed, isKeyed := each.(*ast.KeyValueExpr); isKeyed {
			names = append(names, t.ReadName(keyed.Key))
		}
	}
	return names
}

func (t test) listFieldOfCases(table *ast.CompositeLit, field string) []string {
	position := findFieldPosition(table, field)
	var names []string
	for _, each := range table.Elts {
		if eachCase, isCase := each.(*ast.CompositeLit); isCase {
			if value, found := findField(eachCase, field, position); found {
				names = append(names, t.ReadName(value))
			}
		}
	}
	return names
}

func findFieldPosition(table *ast.CompositeLit, field string) int {
	list, isList := table.Type.(*ast.ArrayType)
	if !isList {
		return -1
	}
	shape, isStruct := list.Elt.(*ast.StructType)
	if !isStruct {
		return -1
	}
	var names []string
	for _, declared := range shape.Fields.List {
		for _, name := range declared.Names {
			names = append(names, name.Name)
		}
	}
	return slices.Index(names, field)
}

func findField(eachCase *ast.CompositeLit, field string, position int) (ast.Expr, bool) {
	for at, each := range eachCase.Elts {
		keyed, isKeyed := each.(*ast.KeyValueExpr)
		if isKeyed && isSameName(keyed.Key, &ast.Ident{Name: field}) {
			return keyed.Value, true
		}
		if !isKeyed && at == position {
			return each, true
		}
	}
	return nil, false
}

func isSameName(one, other ast.Expr) bool {
	first, isFirstName := one.(*ast.Ident)
	second, isSecondName := other.(*ast.Ident)
	return isFirstName && isSecondName && first.Name == second.Name
}

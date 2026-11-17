package cli

import (
	"context"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/spf13/cobra"
	"github.com/trieu04/devt-tunnel/internal/client"
	corecontexts "github.com/trieu04/devt-tunnel/internal/core/contexts"
	"github.com/trieu04/devt-tunnel/internal/platform"
)

func init() { register(contextCommand) }

type contextStatus struct {
	DaemonVersion string `json:"daemonVersion"`
	APIVersion    int    `json:"daemonApiVersion"`
}

func contextCommand(a *app) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "context",
		Short:   "Manage local names for remote daemons",
		Long:    "Create and inspect saved SSH contexts used by --context. Contexts are stored on this client; removing one does not stop tunnels on that server.",
		Example: "  devt-tunnel context ls\n  devt-tunnel context create prod --ssh prod-box\n  devt-tunnel -c prod ls",
		Args:    cobra.NoArgs,
		RunE:    func(cmd *cobra.Command, _ []string) error { return cmd.Help() },
	}
	cmd.AddCommand(contextListCommand(a), contextCreateCommand(a), contextUpdateCommand(a), contextRemoveCommand(a), contextShowCommand(a))
	return localOnly(cmd)
}

func (a *app) loadContextStore() (*corecontexts.Store, corecontexts.File, error) {
	path, err := platform.ContextsFile()
	if err != nil {
		return nil, corecontexts.File{}, err
	}
	store := corecontexts.NewStore(path)
	file, err := store.Load()
	return store, file, err
}

func contextListCommand(a *app) *cobra.Command {
	return &cobra.Command{
		Use:     "ls",
		Short:   "List saved daemon contexts",
		Long:    "List Local first, followed by saved remote contexts with their description, SSH destination and remote command.",
		Example: "  devt-tunnel context ls\n  devt-tunnel context ls --json",
		Args:    cobra.NoArgs,
		RunE: func(_ *cobra.Command, _ []string) error {
			_, file, err := a.loadContextStore()
			if err != nil {
				return err
			}
			slices.SortFunc(file.Contexts, func(a, b corecontexts.Context) int { return strings.Compare(a.Name, b.Name) })
			items := make([]corecontexts.Context, 0, len(file.Contexts)+1)
			items = append(items, corecontexts.Context{Name: corecontexts.Local, Description: "This machine"})
			items = append(items, file.Contexts...)
			if a.json {
				return a.writeJSON(map[string]any{"contexts": items})
			}
			rows := make([][]string, 0, len(items))
			for _, item := range items {
				ssh, command := item.SSH, item.Command
				if item.Name == corecontexts.Local {
					ssh, command = "-", "-"
				} else if command == "" {
					command = corecontexts.DefaultCommand
				}
				rows = append(rows, []string{item.Name, item.Description, ssh, command})
			}
			return a.table([]string{"NAME", "DESCRIPTION", "SSH", "COMMAND"}, rows)
		},
	}
}

func contextCreateCommand(a *app) *cobra.Command {
	item := corecontexts.Context{Command: corecontexts.DefaultCommand}
	var noCheck bool
	cmd := &cobra.Command{
		Use:     "create <name>",
		Short:   "Create and test a remote context",
		Long:    "Save an SSH destination and remote devt-tunnel command, then connect once and print the remote daemon and API versions. A failed check leaves the context saved so it can be fixed with context update. --no-check only saves it.",
		Example: "  devt-tunnel context create prod --ssh prod-box\n  devt-tunnel context create lab --ssh dev@lab:2222 --command /opt/devt-tunnel\n  devt-tunnel context create offline --ssh offline --no-check",
		Args:    cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			item.Name = args[0]
			if err := corecontexts.Validate(item); err != nil {
				return usageError("%v", err)
			}
			store, file, err := a.loadContextStore()
			if err != nil {
				return err
			}
			if _, exists := file.Find(item.Name); exists {
				return usageError("context %q already exists", item.Name)
			}
			if _, err = store.Update(func(file *corecontexts.File) error {
				file.Contexts = append(file.Contexts, item)
				return nil
			}); err != nil {
				return err
			}
			if noCheck {
				return a.writeContextSaved(item.Name, "created without connection check")
			}
			status, err := a.checkContext(cmd.Context(), item)
			if err != nil {
				return &targetError{err: err, hint: "devt-tunnel context update " + item.Name + " --ssh DEST [--command PATH]"}
			}
			return a.writeContextStatus(item, status, "created")
		},
	}
	flags := cmd.Flags()
	flags.StringVar(&item.SSH, "ssh", "", "OpenSSH destination (required)")
	flags.StringVar(&item.Command, "command", item.Command, "Remote devt-tunnel executable")
	flags.StringVar(&item.Description, "description", "", "Short description")
	flags.BoolVar(&noCheck, "no-check", false, "Save without connecting")
	_ = cmd.MarkFlagRequired("ssh")
	return cmd
}

func contextUpdateCommand(a *app) *cobra.Command {
	var ssh, command, description string
	cmd := &cobra.Command{
		Use:     "update <name>",
		Short:   "Update a saved context",
		Long:    "Change one or more fields of a saved remote context. Omitted flags keep their current values; run context show afterward to test the connection.",
		Example: "  devt-tunnel context update prod --ssh new-prod\n  devt-tunnel context update prod --command /opt/devt-tunnel --description 'Production server'",
		Args:    cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if !cmd.Flags().Changed("ssh") && !cmd.Flags().Changed("command") && !cmd.Flags().Changed("description") {
				return usageError("provide --ssh, --command or --description")
			}
			store, file, err := a.loadContextStore()
			if err != nil {
				return err
			}
			item, ok := file.Find(args[0])
			if !ok || item.Name == corecontexts.Local {
				return usageError("unknown context %q", args[0])
			}
			if cmd.Flags().Changed("ssh") {
				item.SSH = ssh
			}
			if cmd.Flags().Changed("command") {
				item.Command = command
			}
			if cmd.Flags().Changed("description") {
				item.Description = description
			}
			if err := corecontexts.Validate(item); err != nil {
				return usageError("%v", err)
			}
			if _, err = store.Update(func(file *corecontexts.File) error {
				for index := range file.Contexts {
					if file.Contexts[index].Name == item.Name {
						file.Contexts[index] = item
						return nil
					}
				}
				return usageError("unknown context %q", item.Name)
			}); err != nil {
				return err
			}
			return a.writeContextSaved(item.Name, "updated")
		},
	}
	cmd.Flags().StringVar(&ssh, "ssh", "", "New OpenSSH destination")
	cmd.Flags().StringVar(&command, "command", "", "New remote executable (empty uses devt-tunnel)")
	cmd.Flags().StringVar(&description, "description", "", "New description (empty clears it)")
	return cmd
}

func contextRemoveCommand(a *app) *cobra.Command {
	return &cobra.Command{
		Use:     "rm <name>...",
		Short:   "Remove saved contexts",
		Long:    "Remove one or more client-side context entries. Tunnels already running on those servers keep running.",
		Example: "  devt-tunnel context rm old-prod\n  devt-tunnel context rm lab staging --json",
		Args:    cobra.MinimumNArgs(1),
		RunE: func(_ *cobra.Command, names []string) error {
			store, file, err := a.loadContextStore()
			if err != nil {
				return err
			}
			remove := make(map[string]bool, len(names))
			for _, name := range names {
				if name == corecontexts.Local {
					return usageError("local context cannot be removed")
				}
				if _, ok := file.Find(name); !ok {
					return usageError("unknown context %q", name)
				}
				remove[name] = true
			}
			if _, err = store.Update(func(file *corecontexts.File) error {
				file.Contexts = slices.DeleteFunc(file.Contexts, func(item corecontexts.Context) bool { return remove[item.Name] })
				return nil
			}); err != nil {
				return err
			}
			removed := make([]string, 0, len(remove))
			for _, name := range names {
				if !slices.Contains(removed, name) {
					removed = append(removed, name)
				}
			}
			if a.json {
				return a.writeJSON(map[string]any{"removed": removed, "tunnelsKeepRunning": true})
			}
			_, err = fmt.Fprintf(a.io.Out, "Removed %s. Tunnels on those servers keep running.\n", strings.Join(removed, ", "))
			return err
		},
	}
}

func contextShowCommand(a *app) *cobra.Command {
	return &cobra.Command{
		Use:     "show <name>",
		Short:   "Show and test a context",
		Long:    "Show a context's fields and connect once to print the daemon and API versions. Local is the built-in context for this machine.",
		Example: "  devt-tunnel context show prod\n  devt-tunnel context show local --json",
		Args:    cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			var item corecontexts.Context
			if args[0] == corecontexts.Local {
				item = corecontexts.Context{Name: corecontexts.Local, Description: "This machine"}
			} else {
				_, file, err := a.loadContextStore()
				if err != nil {
					return err
				}
				var ok bool
				item, ok = file.Find(args[0])
				if !ok {
					return usageError("unknown context %q", args[0])
				}
			}
			status, err := a.checkContext(cmd.Context(), item)
			if err != nil {
				return err
			}
			return a.writeContextStatus(item, status, "reachable")
		},
	}
}

func (a *app) checkContext(ctx context.Context, item corecontexts.Context) (contextStatus, error) {
	timeout := a.timeout
	if item.Name != corecontexts.Local {
		timeout = remoteDialTimeout(a.timeout, a.remoteInteractive())
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var connected *client.Client
	var err error
	if item.Name == corecontexts.Local {
		socket, socketErr := platform.ControlSocket()
		if socketErr != nil {
			return contextStatus{}, &daemonError{socketErr}
		}
		if a.noDaemonStart {
			connected, err = client.Dial(ctx, socket, a.info())
		} else {
			path, pathErr := os.Executable()
			if pathErr != nil {
				return contextStatus{}, pathErr
			}
			connected, err = client.Ensure(ctx, client.EnsureOptions{Socket: socket, Info: a.info(), DaemonPath: path})
		}
		if err != nil {
			return contextStatus{}, &daemonError{err}
		}
	} else {
		connected, err = a.dialRemote(ctx, item)
		if err != nil {
			return contextStatus{}, err
		}
	}
	defer connected.Close()
	hello := connected.Hello()
	return contextStatus{DaemonVersion: hello.DaemonVersion, APIVersion: hello.APIVersion}, nil
}

func (a *app) writeContextSaved(name, status string) error {
	if a.json {
		return a.writeJSON(map[string]any{"name": name, "status": status})
	}
	_, err := fmt.Fprintf(a.io.Out, "%s: %s\n", name, status)
	return err
}

func (a *app) writeContextStatus(item corecontexts.Context, status contextStatus, state string) error {
	if a.json {
		return a.writeJSON(map[string]any{"context": item, "status": state, "daemonVersion": status.DaemonVersion, "daemonApiVersion": status.APIVersion})
	}
	command := item.Command
	if command == "" && item.Name != corecontexts.Local {
		command = corecontexts.DefaultCommand
	}
	if _, err := fmt.Fprintf(a.io.Out, "Name: %s\nDescription: %s\nSSH: %s\nCommand: %s\n", stripControlSequences(item.Name), stripControlSequences(item.Description), stripControlSequences(item.SSH), stripControlSequences(command)); err != nil {
		return err
	}
	_, err := fmt.Fprintf(a.io.Out, "Daemon: %s (API %d)\n", stripControlSequences(status.DaemonVersion), status.APIVersion)
	return err
}
